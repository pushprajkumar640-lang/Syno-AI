import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpeechLanguage, VoiceEngine } from '../types';
import {
  cleanTextForSpeech,
  detectTextLanguage,
  hasSuitableIndianVoice,
  pickBestVoice,
  splitTextForSpeech,
} from '../utils/language';

interface UseSpeechSynthesisOptions {
  voiceEngine: VoiceEngine;
  language: SpeechLanguage;
  speechRate: number;
  preferredVoiceURI: string;
  onSpeakingChange?: (speaking: boolean) => void;
  onFinished?: () => void;
  onError?: (message: string) => void;
}

interface StudioChunkItem {
  id: number;
  text: string;
  lang: 'hi' | 'en' | 'hinglish';
  status: 'pending' | 'fetching' | 'ready' | 'fallback';
  audioBuffer?: AudioBuffer;
  rawBuffer?: ArrayBuffer;
  mimeType?: string;
  fallbackMessage?: string;
  abortController?: AbortController;
}

const MAX_STUDIO_PREFETCH = 2;
const DEVICE_INTER_CHUNK_MS = 8;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function useSpeechSynthesis({
  voiceEngine,
  language,
  speechRate,
  preferredVoiceURI,
  onSpeakingChange,
  onFinished,
  onError,
}: UseSpeechSynthesisOptions) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSupported, setIsSupported] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const cachedVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const deviceQueueRef = useRef<string[]>([]);
  const studioQueueRef = useRef<StudioChunkItem[]>([]);
  const studioChunkSeqRef = useRef(0);
  const studioPlayingRef = useRef(false);
  const studioFallbackActiveRef = useRef(false);
  const studioFirstChunkSentRef = useRef(false);
  const studioBatchBufferRef = useRef('');

  const speakingActiveRef = useRef(false);
  const utteranceActiveRef = useRef(false);
  const streamOpenRef = useRef(false);
  const pausedRef = useRef(false);
  const generationRef = useRef(0);
  const finishedFiredForGenRef = useRef(-1);

  // Web Audio playback refs (reliable across Chrome, Safari, Android, iOS & iframes)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const bufferSourceRef = useRef<AudioBufferSourceNode | null>(null);

  // Fallback HTMLAudioElement refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const detectedLangHintRef = useRef<'hi' | 'en' | 'hinglish' | null>(null);
  const ttsCooldownUntilRef = useRef(0);
  const ttsCooldownNotifiedRef = useRef(false);
  const serverTtsAvailableRef = useRef(false);
  const nextChunkTimerRef = useRef<number | null>(null);
  const startWatchdogRef = useRef<number | null>(null);
  const endWatchdogRef = useRef<number | null>(null);
  const primedSpeechRef = useRef(false);

  const onSpeakingChangeRef = useRef(onSpeakingChange);
  const onFinishedRef = useRef(onFinished);
  const onErrorRef = useRef(onError);
  const speechRateRef = useRef(speechRate);
  const languageRef = useRef(language);
  const preferredVoiceURIRef = useRef(preferredVoiceURI);
  const voiceEngineRef = useRef(voiceEngine);

  onSpeakingChangeRef.current = onSpeakingChange;
  onFinishedRef.current = onFinished;
  onErrorRef.current = onError;
  speechRateRef.current = speechRate;
  languageRef.current = language;
  preferredVoiceURIRef.current = preferredVoiceURI;
  voiceEngineRef.current = voiceEngine;

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setIsSupported(false);
      return;
    }

    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      if (available.length > 0) {
        cachedVoicesRef.current = available;
        setVoices(available);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    const preloadTimer = window.setTimeout(loadVoices, 300);
    return () => {
      window.clearTimeout(preloadTimer);
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  // Probe server Indian TTS availability once on mount so we know if external/Gemini TTS is usable
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ttsAvailable?: boolean;
            externalIndianTts?: boolean;
            ttsRetryAfterSec?: number;
          } | null,
        ) => {
          if (cancelled || !data) return;
          serverTtsAvailableRef.current = Boolean(data.ttsAvailable || data.externalIndianTts);
          if (!data.ttsAvailable && typeof data.ttsRetryAfterSec === 'number' && data.ttsRetryAfterSec > 0) {
            ttsCooldownUntilRef.current = Date.now() + data.ttsRetryAfterSec * 1000;
          }
        },
      )
      .catch(() => {
        // Offline or dev server restarting; keep false until next call
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resolveLang = useCallback(
    (text: string, explicitHint?: 'hi' | 'en' | 'hinglish'): 'hi' | 'en' | 'hinglish' => {
      const langPref = languageRef.current;
      if (langPref === 'hindi') return 'hi';
      if (langPref === 'hinglish') return 'hinglish';
      if (langPref === 'english') return 'en';
      const chunkDetected = explicitHint ?? detectTextLanguage(text);
      if (!detectedLangHintRef.current) {
        detectedLangHintRef.current = chunkDetected;
      } else if (detectedLangHintRef.current === 'en' && chunkDetected !== 'en') {
        // Upgrade from English if subsequent text reveals Hindi or Hinglish
        detectedLangHintRef.current = chunkDetected;
      }
      return detectedLangHintRef.current;
    },
    [],
  );

  const ensureAudioContext = useCallback((): AudioContext | null => {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      try {
        audioCtxRef.current = new Ctor();
      } catch {
        return null;
      }
    }
    return audioCtxRef.current;
  }, []);

  const cleanupAudioNodes = useCallback(() => {
    if (nextChunkTimerRef.current !== null) {
      window.clearTimeout(nextChunkTimerRef.current);
      nextChunkTimerRef.current = null;
    }

    // Abort all in-flight studio chunk fetches
    for (const item of studioQueueRef.current) {
      if (item.abortController) {
        item.abortController.abort();
        item.abortController = undefined;
      }
    }

    // Stop active Web Audio BufferSource safely
    if (bufferSourceRef.current) {
      const src = bufferSourceRef.current;
      bufferSourceRef.current = null;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }

    // Resume suspended context so future plays aren't stuck suspended
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }

    // Detach handlers before clearing src so browsers do NOT fire spurious error events
    if (audioRef.current) {
      const el = audioRef.current;
      audioRef.current = null;
      el.onended = null;
      el.onerror = null;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch {
        // ignore
      }
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  const updateSpeakingState = useCallback((speaking: boolean, paused: boolean) => {
    if (speakingActiveRef.current === speaking && pausedRef.current === paused) return;
    speakingActiveRef.current = speaking;
    pausedRef.current = paused;
    setIsSpeaking(speaking);
    setIsPaused(paused);
    onSpeakingChangeRef.current?.(speaking && !paused);
  }, []);

  const finishIfIdle = useCallback(
    (gen: number) => {
      if (gen !== generationRef.current) return;
      if (streamOpenRef.current) return;
      if (utteranceActiveRef.current || studioPlayingRef.current) return;
      if (deviceQueueRef.current.length > 0 || studioQueueRef.current.length > 0) return;
      if (studioBatchBufferRef.current.trim().length > 0) return;
      if (finishedFiredForGenRef.current === gen) return;

      finishedFiredForGenRef.current = gen;
      detectedLangHintRef.current = null;
      updateSpeakingState(false, false);
      onFinishedRef.current?.();
    },
    [updateSpeakingState],
  );

  const clearWatchdogs = useCallback(() => {
    if (startWatchdogRef.current !== null) {
      window.clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = null;
    }
    if (endWatchdogRef.current !== null) {
      window.clearTimeout(endWatchdogRef.current);
      endWatchdogRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    generationRef.current += 1;
    clearWatchdogs();
    deviceQueueRef.current = [];
    studioBatchBufferRef.current = '';
    studioPlayingRef.current = false;
    studioFallbackActiveRef.current = false;
    studioFirstChunkSentRef.current = false;
    streamOpenRef.current = false;
    utteranceActiveRef.current = false;
    activeUtteranceRef.current = null;
    detectedLangHintRef.current = null;
    cleanupAudioNodes();
    studioQueueRef.current = [];
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser quirks
      }
    }
    updateSpeakingState(false, false);
  }, [cleanupAudioNodes, clearWatchdogs, updateSpeakingState]);

  const waitForVoices = useCallback(async (): Promise<SpeechSynthesisVoice[]> => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    if (cachedVoicesRef.current.length > 0) return cachedVoicesRef.current;

    const immediate = window.speechSynthesis.getVoices();
    if (immediate.length > 0) {
      cachedVoicesRef.current = immediate;
      setVoices(immediate);
      return immediate;
    }

    return new Promise((resolve) => {
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
        const loaded = window.speechSynthesis.getVoices();
        if (loaded.length > 0) {
          cachedVoicesRef.current = loaded;
          setVoices(loaded);
        }
        resolve(loaded);
      };
      const onVoices = () => done();
      window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
      window.setTimeout(done, 600);
    });
  }, []);

  const speakNextDeviceChunk = useCallback(
    async (gen: number, allowRetry = true) => {
      if (gen !== generationRef.current) return;
      if (utteranceActiveRef.current) return;

      if (deviceQueueRef.current.length === 0) {
        utteranceActiveRef.current = false;
        activeUtteranceRef.current = null;
        finishIfIdle(gen);
        return;
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        deviceQueueRef.current = [];
        streamOpenRef.current = false;
        utteranceActiveRef.current = false;
        activeUtteranceRef.current = null;
        updateSpeakingState(false, false);
        onErrorRef.current?.('Speech synthesis is unavailable in this browser.');
        finishIfIdle(gen);
        return;
      }

      const rawChunk = deviceQueueRef.current.shift()!;
      const text = cleanTextForSpeech(rawChunk).replace(/\n+/g, ' ').trim();
      if (!text) {
        void speakNextDeviceChunk(gen);
        return;
      }

      utteranceActiveRef.current = true;
      const allVoices = await waitForVoices();
      if (gen !== generationRef.current) {
        utteranceActiveRef.current = false;
        return;
      }

      // Chrome silently drops speak() if called synchronously right after cancel()
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        await new Promise((r) => window.setTimeout(r, 65));
        if (gen !== generationRef.current) {
          utteranceActiveRef.current = false;
          return;
        }
      }

      const detected = resolveLang(text);
      const utterance = new SpeechSynthesisUtterance(text);
      activeUtteranceRef.current = utterance; // Prevent browser GC from killing long speech

      const voice = pickBestVoice(allVoices, detected, preferredVoiceURIRef.current, text);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = detected === 'hi' ? 'hi-IN' : 'en-IN';
      }

      utterance.rate = Math.min(1.4, Math.max(0.75, speechRateRef.current));
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      let started = false;
      clearWatchdogs();

      const advanceAfterChunk = () => {
        clearWatchdogs();
        if (gen !== generationRef.current) return;
        if (activeUtteranceRef.current === utterance) {
          activeUtteranceRef.current = null;
        }
        utteranceActiveRef.current = false;
        if (deviceQueueRef.current.length > 0) {
          nextChunkTimerRef.current = window.setTimeout(() => {
            nextChunkTimerRef.current = null;
            void speakNextDeviceChunk(gen);
          }, DEVICE_INTER_CHUNK_MS);
        } else {
          finishIfIdle(gen);
        }
      };

      utterance.onstart = () => {
        if (gen !== generationRef.current) return;
        started = true;
        if (startWatchdogRef.current !== null) {
          window.clearTimeout(startWatchdogRef.current);
          startWatchdogRef.current = null;
        }
        console.log(
          `[SYNO TTS] device speaking (${utterance.lang}, voice=${utterance.voice?.name ?? 'default'}): "${text.slice(0, 60)}"`,
        );
        updateSpeakingState(true, false);

        const maxMs = Math.max(12_000, text.length * 140);
        endWatchdogRef.current = window.setTimeout(() => {
          endWatchdogRef.current = null;
          if (gen === generationRef.current && activeUtteranceRef.current === utterance) {
            console.warn('[SYNO TTS] device utterance end watchdog triggered');
            try {
              window.speechSynthesis.cancel();
            } catch {
              // ignore
            }
            advanceAfterChunk();
          }
        }, maxMs);
      };

      utterance.onend = () => {
        advanceAfterChunk();
      };

      utterance.onerror = (event) => {
        clearWatchdogs();
        if (gen !== generationRef.current) return;
        if (activeUtteranceRef.current === utterance) {
          activeUtteranceRef.current = null;
        }
        utteranceActiveRef.current = false;
        if (event.error === 'interrupted' || event.error === 'canceled') return;
        console.warn('[SYNO TTS] device utterance error:', event.error);
        if (event.error === 'not-allowed') {
          deviceQueueRef.current = [];
          streamOpenRef.current = false;
          updateSpeakingState(false, false);
          onErrorRef.current?.('Browser blocked audio playback. Tap the mic to enable audio.');
          finishIfIdle(gen);
          return;
        }
        if (deviceQueueRef.current.length > 0) {
          nextChunkTimerRef.current = window.setTimeout(() => {
            nextChunkTimerRef.current = null;
            void speakNextDeviceChunk(gen);
          }, 30);
        } else {
          updateSpeakingState(false, false);
          onErrorRef.current?.('Device voice playback failed.');
          finishIfIdle(gen);
        }
      };

      // Guard against Chrome/Android silently failing without firing onstart/onerror
      startWatchdogRef.current = window.setTimeout(() => {
        startWatchdogRef.current = null;
        if (started || gen !== generationRef.current || activeUtteranceRef.current !== utterance) return;
        console.warn('[SYNO TTS] device utterance failed to start within 2600ms');
        activeUtteranceRef.current = null;
        utteranceActiveRef.current = false;
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        if (allowRetry) {
          deviceQueueRef.current.unshift(rawChunk);
          nextChunkTimerRef.current = window.setTimeout(() => {
            nextChunkTimerRef.current = null;
            void speakNextDeviceChunk(gen, false);
          }, 120);
        } else {
          deviceQueueRef.current = [];
          streamOpenRef.current = false;
          updateSpeakingState(false, false);
          onErrorRef.current?.('Audio playback could not start on this device.');
          finishIfIdle(gen);
        }
      }, 2600);

      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        window.speechSynthesis.speak(utterance);
      } catch (err) {
        clearWatchdogs();
        console.warn('[SYNO TTS] speechSynthesis.speak threw:', err);
        activeUtteranceRef.current = null;
        utteranceActiveRef.current = false;
        deviceQueueRef.current = [];
        streamOpenRef.current = false;
        updateSpeakingState(false, false);
        onErrorRef.current?.('Could not start device voice playback.');
        finishIfIdle(gen);
      }
    },
    [clearWatchdogs, finishIfIdle, resolveLang, updateSpeakingState, waitForVoices],
  );

  // Refs for mutual recursion between studio pipeline & prefetch worker
  const playNextStudioRef = useRef<(gen: number) => void>(() => {});
  const prefetchStudioRef = useRef<(gen: number) => void>(() => {});

  const handoffRemainingStudioToDevice = useCallback(
    (gen: number, notice?: string) => {
      if (gen !== generationRef.current) return;
      studioFallbackActiveRef.current = true;
      studioPlayingRef.current = false;

      // Drain remaining unplayed studio items + any buffered text in exact FIFO order
      const remaining: string[] = [];
      for (const item of studioQueueRef.current) {
        if (item.abortController) {
          item.abortController.abort();
          item.abortController = undefined;
        }
        if (item.text.trim()) remaining.push(item.text);
      }
      studioQueueRef.current = [];

      if (studioBatchBufferRef.current.trim()) {
        remaining.push(studioBatchBufferRef.current.trim());
        studioBatchBufferRef.current = '';
      }

      if (notice && !ttsCooldownNotifiedRef.current) {
        ttsCooldownNotifiedRef.current = true;
        onErrorRef.current?.(notice);
      }

      for (const chunk of remaining) {
        const bounded = splitTextForSpeech(chunk, 190);
        if (bounded.length > 0) deviceQueueRef.current.push(...bounded);
      }

      if (deviceQueueRef.current.length > 0) {
        void speakNextDeviceChunk(gen);
      } else {
        finishIfIdle(gen);
      }
    },
    [finishIfIdle, speakNextDeviceChunk],
  );

  const fetchStudioChunk = useCallback(
    async (item: StudioChunkItem, gen: number) => {
      if (gen !== generationRef.current || studioFallbackActiveRef.current) return;

      if (Date.now() < ttsCooldownUntilRef.current) {
        item.status = 'fallback';
        item.fallbackMessage = 'AI voice limit reached — using device voice.';
        if (studioQueueRef.current[0]?.id === item.id && !studioPlayingRef.current) {
          playNextStudioRef.current(gen);
        }
        return;
      }

      item.status = 'fetching';
      const controller = new AbortController();
      item.abortController = controller;

      try {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: item.text, language: item.lang }),
          signal: controller.signal,
        });
        item.abortController = undefined;

        if (gen !== generationRef.current) return;

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          let errMsg = 'AI voice temporarily unavailable — using device voice.';
          let retryAfterSec = 60;
          let isQuotaFallback = response.status === 429;
          try {
            const payload = (await response.json()) as {
              fallback?: boolean;
              reason?: string;
              retryAfterSec?: number;
              message?: string;
              error?: string;
            };
            if (payload.fallback || payload.reason === 'quota') isQuotaFallback = true;
            if (typeof payload.retryAfterSec === 'number' && payload.retryAfterSec > 0) {
              retryAfterSec = payload.retryAfterSec;
            }
            if (payload.message) errMsg = payload.message;
            else if (response.status === 429) errMsg = 'AI voice limit reached — using device voice.';
            else if (payload.error) errMsg = `${payload.error} Using device voice.`;
          } catch {
            // keep default notice
          }
          if (isQuotaFallback) {
            ttsCooldownUntilRef.current = Date.now() + Math.max(30, retryAfterSec) * 1000;
          }
          item.status = 'fallback';
          item.fallbackMessage = errMsg;
          if (studioQueueRef.current[0]?.id === item.id && !studioPlayingRef.current) {
            playNextStudioRef.current(gen);
          }
          return;
        }

        if (!response.ok) {
          item.status = 'fallback';
          item.fallbackMessage =
            response.status === 429
              ? 'AI voice limit reached — using device voice.'
              : 'AI voice temporarily unavailable — using device voice.';
          if (studioQueueRef.current[0]?.id === item.id && !studioPlayingRef.current) {
            playNextStudioRef.current(gen);
          }
          return;
        }

        const arrayBuffer = await response.arrayBuffer();
        if (gen !== generationRef.current) return;

        if (!arrayBuffer || arrayBuffer.byteLength < 44) {
          item.status = 'fallback';
          item.fallbackMessage = 'AI audio was empty — using device voice.';
          if (studioQueueRef.current[0]?.id === item.id && !studioPlayingRef.current) {
            playNextStudioRef.current(gen);
          }
          return;
        }

        item.rawBuffer = arrayBuffer;
        item.mimeType = contentType || 'audio/wav';

        // Pre-decode immediately into an AudioBuffer so playback transition is instant (~0ms gap)
        const ctx = ensureAudioContext();
        if (ctx) {
          try {
            if (ctx.state === 'suspended') {
              await ctx.resume().catch(() => {});
            }
            const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
            if (gen !== generationRef.current) return;
            item.audioBuffer = decoded;
            item.rawBuffer = undefined; // Free duplicate compressed bytes once decoded
          } catch {
            // Fall through to HTMLAudioElement playback using rawBuffer
          }
        }

        item.status = 'ready';
        if (studioQueueRef.current[0]?.id === item.id && !studioPlayingRef.current) {
          playNextStudioRef.current(gen);
        }
      } catch (err) {
        item.abortController = undefined;
        if ((err as Error)?.name === 'AbortError' || gen !== generationRef.current) return;
        item.status = 'fallback';
        item.fallbackMessage = 'AI voice unavailable — using device voice.';
        if (studioQueueRef.current[0]?.id === item.id && !studioPlayingRef.current) {
          playNextStudioRef.current(gen);
        }
      }
    },
    [ensureAudioContext],
  );

  const prefetchStudioPipeline = useCallback(
    (gen: number) => {
      if (gen !== generationRef.current || studioFallbackActiveRef.current) return;
      let activeOrQueuedFetches = 0;
      for (const item of studioQueueRef.current) {
        if (item.status === 'fetching') {
          activeOrQueuedFetches++;
          continue;
        }
        if (item.status === 'pending') {
          if (activeOrQueuedFetches >= MAX_STUDIO_PREFETCH + (studioPlayingRef.current ? 0 : 1)) {
            break;
          }
          activeOrQueuedFetches++;
          void fetchStudioChunk(item, gen);
        }
      }
    },
    [fetchStudioChunk],
  );

  const playNextStudioChunk = useCallback(
    (gen: number) => {
      if (gen !== generationRef.current) return;
      if (studioPlayingRef.current) return;

      prefetchStudioPipeline(gen);

      const head = studioQueueRef.current[0];
      if (!head) {
        finishIfIdle(gen);
        return;
      }

      if (head.status === 'pending' || head.status === 'fetching') {
        // Wait for head fetch to resolve — fetchStudioChunk triggers playNextStudioChunk when ready
        return;
      }

      if (head.status === 'fallback') {
        handoffRemainingStudioToDevice(gen, head.fallbackMessage);
        return;
      }

      // Remove head right as playback begins
      studioQueueRef.current.shift();
      studioPlayingRef.current = true;

      // Trigger prefetch for the NEXT chunks immediately while this chunk plays!
      prefetchStudioPipeline(gen);

      const onChunkEnded = () => {
        if (gen !== generationRef.current) return;
        studioPlayingRef.current = false;
        if (studioQueueRef.current.length > 0) {
          playNextStudioRef.current(gen);
        } else {
          finishIfIdle(gen);
        }
      };

      // Primary path: zero-gap Web Audio API playback from pre-decoded AudioBuffer
      if (head.audioBuffer) {
        const ctx = ensureAudioContext();
        if (ctx) {
          if (ctx.state === 'suspended' && !pausedRef.current) {
            void ctx.resume().catch(() => {});
          }
          const source = ctx.createBufferSource();
          source.buffer = head.audioBuffer;
          source.playbackRate.value = Math.min(1.4, Math.max(0.75, speechRateRef.current));
          source.connect(ctx.destination);
          bufferSourceRef.current = source;

          source.onended = () => {
            if (gen !== generationRef.current) return;
            if (bufferSourceRef.current === source) {
              bufferSourceRef.current = null;
            }
            onChunkEnded();
          };

          try {
            source.start(0);
            updateSpeakingState(true, false);
            return;
          } catch {
            bufferSourceRef.current = null;
            studioPlayingRef.current = false;
            studioQueueRef.current.unshift(head);
            handoffRemainingStudioToDevice(gen, 'Audio playback unavailable — using device voice.');
            return;
          }
        }
      }

      // Secondary path: HTMLAudioElement playback for browsers where decodeAudioData failed
      if (head.rawBuffer) {
        const blob = new Blob([head.rawBuffer], { type: head.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio();
        audio.preload = 'auto';
        audio.src = url;
        audio.playbackRate = Math.min(1.4, Math.max(0.75, speechRateRef.current));
        audioRef.current = audio;

        audio.onended = () => {
          if (gen !== generationRef.current) return;
          if (audioRef.current === audio) {
            audio.onended = null;
            audio.onerror = null;
            audioRef.current = null;
          }
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          onChunkEnded();
        };

        audio.onerror = () => {
          if (gen !== generationRef.current) return;
          if (audioRef.current === audio) {
            audio.onended = null;
            audio.onerror = null;
            audioRef.current = null;
          }
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          studioPlayingRef.current = false;
          studioQueueRef.current.unshift(head);
          handoffRemainingStudioToDevice(gen, 'AI voice unavailable — using device voice.');
        };

        audio.play().then(() => {
          if (gen === generationRef.current) {
            updateSpeakingState(true, false);
          }
        }).catch((err) => {
          if (gen !== generationRef.current) return;
          if (audioRef.current === audio) {
            audio.onended = null;
            audio.onerror = null;
            audioRef.current = null;
          }
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          studioPlayingRef.current = false;
          const notice =
            (err as Error)?.name === 'NotAllowedError'
              ? 'Autoplay blocked by browser — tap the mic to enable audio.'
              : 'AI voice unavailable — using device voice.';
          studioQueueRef.current.unshift(head);
          handoffRemainingStudioToDevice(gen, notice);
        });
        return;
      }

      studioPlayingRef.current = false;
      studioQueueRef.current.unshift(head);
      handoffRemainingStudioToDevice(gen, 'AI audio could not play — using device voice.');
    },
    [
      ensureAudioContext,
      finishIfIdle,
      handoffRemainingStudioToDevice,
      prefetchStudioPipeline,
      updateSpeakingState,
    ],
  );

  playNextStudioRef.current = playNextStudioChunk;
  prefetchStudioRef.current = prefetchStudioPipeline;

  const pushStudioTextItem = useCallback(
    (rawText: string, gen: number, explicitHint?: 'hi' | 'en' | 'hinglish') => {
      const cleaned = cleanTextForSpeech(rawText).replace(/\n+/g, ' ').trim();
      if (!cleaned) return;
      const lang = resolveLang(cleaned, explicitHint);
      const bounded = splitTextForSpeech(cleaned, 340);
      for (const piece of bounded) {
        studioQueueRef.current.push({
          id: ++studioChunkSeqRef.current,
          text: piece,
          lang,
          status: 'pending',
        });
      }
      playNextStudioChunk(gen);
    },
    [playNextStudioChunk, resolveLang],
  );

  // Unlock both Web Audio and SpeechSynthesis on user gesture (critical for mobile & iframes)
  const primeAudio = useCallback(() => {
    const ctx = ensureAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const available = window.speechSynthesis.getVoices();
        if (available.length > 0) {
          cachedVoicesRef.current = available;
          setVoices(available);
        }
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        // Speak a silent 0-volume utterance inside the tap gesture so Android Chrome allows async TTS later
        if (!primedSpeechRef.current && !window.speechSynthesis.speaking) {
          primedSpeechRef.current = true;
          const unlockUtterance = new SpeechSynthesisUtterance(' ');
          unlockUtterance.volume = 0;
          unlockUtterance.rate = 10;
          window.speechSynthesis.speak(unlockUtterance);
        }
      } catch {
        // ignore
      }
    }
  }, [ensureAudioContext]);

  const beginStream = useCallback(
    (langHint?: 'hi' | 'en' | 'hinglish') => {
      stop();
      streamOpenRef.current = true;
      studioFallbackActiveRef.current = false;
      studioFirstChunkSentRef.current = false;
      studioBatchBufferRef.current = '';
      if (langHint) {
        detectedLangHintRef.current = langHint;
      }
    },
    [stop],
  );

  const enqueueChunk = useCallback(
    (sentence: string, langHint?: 'hi' | 'en' | 'hinglish') => {
      const gen = generationRef.current;
      const cleaned = cleanTextForSpeech(sentence);
      if (!cleaned) return;

      // Lock voice language once on the first meaningful sentence
      const lang = resolveLang(cleaned, langHint);

      const availableVoices =
        cachedVoicesRef.current.length > 0
          ? cachedVoicesRef.current
          : typeof window !== 'undefined' && 'speechSynthesis' in window
            ? window.speechSynthesis.getVoices()
            : [];
      const deviceHasIndianVoice =
        Boolean(preferredVoiceURIRef.current) ||
        availableVoices.length === 0 ||
        hasSuitableIndianVoice(availableVoices, lang, cleaned);

      const shouldAutoUpgradeToServerIndianTts =
        voiceEngineRef.current === 'instant' &&
        !deviceHasIndianVoice &&
        serverTtsAvailableRef.current &&
        Date.now() >= ttsCooldownUntilRef.current;

      const useStudio =
        (voiceEngineRef.current === 'studio' || shouldAutoUpgradeToServerIndianTts) &&
        !studioFallbackActiveRef.current &&
        Date.now() >= ttsCooldownUntilRef.current;

      if (!useStudio) {
        if (
          voiceEngineRef.current === 'studio' &&
          Date.now() < ttsCooldownUntilRef.current &&
          !ttsCooldownNotifiedRef.current
        ) {
          ttsCooldownNotifiedRef.current = true;
          onErrorRef.current?.('AI voice limit reached — using device voice.');
        }
        const chunks = splitTextForSpeech(cleaned, 190);
        if (chunks.length === 0) return;
        deviceQueueRef.current.push(...chunks);
        if (!utteranceActiveRef.current) {
          void speakNextDeviceChunk(gen);
        }
        return;
      }

      // Studio streaming TTS: send the VERY FIRST complete sentence immediately for lowest latency!
      if (!studioFirstChunkSentRef.current) {
        studioFirstChunkSentRef.current = true;
        pushStudioTextItem(cleaned, gen, lang);
        return;
      }

      // Subsequent sentences: batch slightly (up to ~280 chars) while chunk #1 plays for fewer round-trips & smoother prosody
      const merged = studioBatchBufferRef.current
        ? `${studioBatchBufferRef.current} ${cleaned}`
        : cleaned;
      if (merged.length >= 240 || studioQueueRef.current.length === 0) {
        studioBatchBufferRef.current = '';
        pushStudioTextItem(merged, gen, lang);
      } else {
        studioBatchBufferRef.current = merged;
      }
    },
    [pushStudioTextItem, resolveLang, speakNextDeviceChunk],
  );

  const endStream = useCallback(
    (langHint?: 'hi' | 'en' | 'hinglish') => {
      const gen = generationRef.current;
      streamOpenRef.current = false;

      if (studioBatchBufferRef.current.trim()) {
        const trailing = studioBatchBufferRef.current.trim();
        studioBatchBufferRef.current = '';
        if (
          (voiceEngineRef.current === 'studio' || studioFirstChunkSentRef.current) &&
          !studioFallbackActiveRef.current &&
          Date.now() >= ttsCooldownUntilRef.current
        ) {
          pushStudioTextItem(trailing, gen, langHint);
        } else {
          const chunks = splitTextForSpeech(trailing, 190);
          if (chunks.length > 0) {
            deviceQueueRef.current.push(...chunks);
            if (!utteranceActiveRef.current) void speakNextDeviceChunk(gen);
          }
        }
      }

      finishIfIdle(gen);
    },
    [finishIfIdle, pushStudioTextItem, speakNextDeviceChunk],
  );

  const speakFull = useCallback(
    (text: string, detectedHint?: 'hi' | 'en' | 'hinglish') => {
      const cleaned = cleanTextForSpeech(text);
      if (!cleaned) return;
      const resolved =
        languageRef.current === 'hindi'
          ? 'hi'
          : languageRef.current === 'hinglish'
            ? 'hinglish'
            : languageRef.current === 'english'
              ? 'en'
              : (detectedHint ?? detectTextLanguage(cleaned));

      beginStream(resolved);

      // Split into snappy first chunk + smooth subsequent chunks using the exact same streaming pipeline
      const chunks =
        voiceEngineRef.current === 'studio' && Date.now() >= ttsCooldownUntilRef.current
          ? splitTextForSpeech(text, 180)
          : splitTextForSpeech(text, 190);

      for (const chunk of chunks) {
        enqueueChunk(chunk, resolved);
      }
      endStream(resolved);
    },
    [beginStream, endStream, enqueueChunk],
  );

  const pause = useCallback(() => {
    if (!speakingActiveRef.current || pausedRef.current) return;
    if (bufferSourceRef.current && audioCtxRef.current && audioCtxRef.current.state === 'running') {
      void audioCtxRef.current.suspend().catch(() => {});
      updateSpeakingState(true, true);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      updateSpeakingState(true, true);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.pause();
        updateSpeakingState(true, true);
      } catch {
        // ignore
      }
    }
  }, [updateSpeakingState]);

  const resume = useCallback(() => {
    if (!speakingActiveRef.current || !pausedRef.current) return;
    if (bufferSourceRef.current && audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
      updateSpeakingState(true, false);
      return;
    }
    if (audioRef.current) {
      void audioRef.current.play().catch(() => {});
      updateSpeakingState(true, false);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
        updateSpeakingState(true, false);
      } catch {
        // ignore
      }
    }
  }, [updateSpeakingState]);

  useEffect(() => {
    return () => {
      stop();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stop]);

  return {
    isSpeaking,
    isPaused,
    isSupported,
    voices,
    beginStream,
    enqueueChunk,
    endStream,
    speakFull,
    pause,
    resume,
    stop,
    primeAudio,
  };
}
