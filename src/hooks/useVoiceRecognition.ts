import { useCallback, useEffect, useRef, useState } from 'react';
import type { MicPhase, SpeechLanguage } from '../types';
import { detectWakeWord, getRecognitionLocale } from '../utils/language';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  onresult: ((this: SpeechRecognitionInstance, ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((this: SpeechRecognitionInstance, ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function isAndroidOrMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function pickSupportedRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

interface UseVoiceRecognitionOptions {
  language: SpeechLanguage;
  silenceSubmitMs?: number;
  onFinalTranscript: (text: string) => void;
  onWakeWordDetected: (remainder: string) => void;
  onPermissionError?: (message: string) => void;
  onRecognitionError?: (message: string) => void;
  onNoSpeech?: () => void;
}

export function useVoiceRecognition({
  language,
  silenceSubmitMs = 1250,
  onFinalTranscript,
  onWakeWordDetected,
  onPermissionError,
  onRecognitionError,
  onNoSpeech,
}: UseVoiceRecognitionOptions) {
  const [isSupported] = useState(
    () =>
      Boolean(getSpeechRecognitionCtor()) ||
      (typeof MediaRecorder !== 'undefined' && Boolean(navigator?.mediaDevices?.getUserMedia)),
  );
  const [micPhase, setMicPhase] = useState<MicPhase>('idle');
  const [isWakeListening, setIsWakeListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [permissionState, setPermissionState] = useState<'unknown' | 'granted' | 'denied'>('unknown');

  const isListening = micPhase === 'listening' || micPhase === 'recording';
  const isRecording = micPhase === 'recording';
  const isTranscribing = micPhase === 'transcribing';

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeRecognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalBufferRef = useRef('');
  const latestInterimRef = useRef('');
  const submittedRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const shouldBeListeningRef = useRef(false);
  const wakeModeActiveRef = useRef(false);
  const wakeRestartTimerRef = useRef<number | null>(null);
  const listenRestartTimerRef = useRef<number | null>(null);
  const consecutiveEmptyRestartsRef = useRef(0);
  const forceMediaRecorderRef = useRef(isAndroidOrMobile());

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const bargeInRafRef = useRef<number | null>(null);
  const bargeInStreakRef = useRef(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);
  const hasSpokenRef = useRef(false);
  const speechStreakFramesRef = useRef(0);
  const peakRmsRef = useRef(0);
  const lastSpeechAtRef = useRef(0);
  const recorderStartedAtRef = useRef(0);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const sessionTokenRef = useRef(0);

  const onFinalRef = useRef(onFinalTranscript);
  const onWakeRef = useRef(onWakeWordDetected);
  const onPermErrRef = useRef(onPermissionError);
  const onRecErrRef = useRef(onRecognitionError);
  const onNoSpeechRef = useRef(onNoSpeech);
  const languageRef = useRef(language);
  const silenceSubmitMsRef = useRef(silenceSubmitMs);

  onFinalRef.current = onFinalTranscript;
  onWakeRef.current = onWakeWordDetected;
  onPermErrRef.current = onPermissionError;
  onRecErrRef.current = onRecognitionError;
  onNoSpeechRef.current = onNoSpeech;
  languageRef.current = language;
  silenceSubmitMsRef.current = silenceSubmitMs;

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const clearWakeRestartTimer = useCallback(() => {
    if (wakeRestartTimerRef.current !== null) {
      window.clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
  }, []);

  const clearListenRestartTimer = useCallback(() => {
    if (listenRestartTimerRef.current !== null) {
      window.clearTimeout(listenRestartTimerRef.current);
      listenRestartTimerRef.current = null;
    }
  }, []);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopBargeInMonitor = useCallback(() => {
    if (bargeInRafRef.current !== null) {
      cancelAnimationFrame(bargeInRafRef.current);
      bargeInRafRef.current = null;
    }
    bargeInStreakRef.current = 0;
  }, []);

  const releaseMicStream = useCallback(() => {
    stopMeter();
    stopBargeInMonitor();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [stopBargeInMonitor, stopMeter]);

  const ensureMicAnalyser = useCallback(async (): Promise<AnalyserNode | null> => {
    if (analyserRef.current && mediaStreamRef.current?.active) {
      if (audioCtxRef.current?.state === 'suspended') {
        await audioCtxRef.current.resume().catch(() => {});
      }
      return analyserRef.current;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      setPermissionState('granted');
      return analyser;
    } catch (err) {
      const name = (err as { name?: string })?.name;
      console.warn('[SYNO Voice] getUserMedia failed:', name, err);
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setPermissionState('denied');
        onPermErrRef.current?.(
          'Microphone permission denied. Please allow microphone access in browser settings.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onPermErrRef.current?.('No microphone found on this device.');
      } else {
        onPermErrRef.current?.('Could not access device microphone.');
      }
      return null;
    }
  }, []);

  const stopWakeWord = useCallback(() => {
    wakeModeActiveRef.current = false;
    clearWakeRestartTimer();
    if (wakeRecognitionRef.current) {
      const rec = wakeRecognitionRef.current;
      wakeRecognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
    }
    setIsWakeListening(false);
  }, [clearWakeRestartTimer]);

  const stopMediaRecorder = useCallback(
    (discard = false) => {
      discardRecordingRef.current = discard;
      clearSilenceTimer();
      stopMeter();
      if (mediaRecorderRef.current) {
        const rec = mediaRecorderRef.current;
        if (rec.state !== 'inactive') {
          try {
            if (discard) {
              rec.ondataavailable = null;
              rec.onstop = null;
              audioChunksRef.current = [];
            }
            rec.stop();
          } catch {
            // ignore
          }
        }
        if (discard) {
          mediaRecorderRef.current = null;
        }
      }
      if (discard) {
        audioChunksRef.current = [];
        setMicPhase('idle');
        setInterimText('');
      }
    },
    [clearSilenceTimer, stopMeter],
  );

  const stopListening = useCallback(
    (discard = false) => {
      sessionTokenRef.current += 1;
      shouldBeListeningRef.current = false;
      clearSilenceTimer();
      clearListenRestartTimer();
      stopMeter();

      if (discard && transcribeAbortRef.current) {
        transcribeAbortRef.current.abort();
        transcribeAbortRef.current = null;
      }

      if (recognitionRef.current) {
        const rec = recognitionRef.current;
        recognitionRef.current = null;
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          if (discard) rec.abort();
          else rec.stop();
        } catch {
          // ignore
        }
      }

      stopMediaRecorder(discard);
      setMicPhase('idle');
      if (discard) {
        finalBufferRef.current = '';
        latestInterimRef.current = '';
        setInterimText('');
      }
    },
    [clearListenRestartTimer, clearSilenceTimer, stopMediaRecorder, stopMeter],
  );

  const commitTranscript = useCallback(() => {
  if (submittedRef.current) return;

  // Submit only confirmed final speech, never interim text
  const text = finalBufferRef.current
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) {
    latestInterimRef.current = '';
    setInterimText('');
    return;
  }

  submittedRef.current = true;
  shouldBeListeningRef.current = false;
  clearSilenceTimer();
  clearListenRestartTimer();

  setInterimText('');
  finalBufferRef.current = '';
  latestInterimRef.current = '';

  if (recognitionRef.current) {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;

    try {
      rec.stop();
    } catch {
      // ignore
    }
  }

  stopMeter();
  setMicPhase('idle');

  console.log('[SYNO Voice] Confirmed transcript:', text);
  onFinalRef.current(text);
}, [clearListenRestartTimer, clearSilenceTimer, stopMeter]);

  const startMediaRecorderFallback = useCallback(async () => {
    stopWakeWord();
    stopBargeInMonitor();
    stopListening(true);

    const token = ++sessionTokenRef.current;
    console.log('[SYNO Voice] Starting MediaRecorder pipeline...');

    const analyser = await ensureMicAnalyser();
    if (token !== sessionTokenRef.current) return;
    if (!mediaStreamRef.current) {
      setMicPhase('idle');
      return;
    }

    shouldBeListeningRef.current = true;
    submittedRef.current = false;
    discardRecordingRef.current = false;
    hasSpokenRef.current = false;
    speechStreakFramesRef.current = 0;
    peakRmsRef.current = 0;
    recorderStartedAtRef.current = performance.now();
    lastSpeechAtRef.current = performance.now();
    audioChunksRef.current = [];
    setInterimText('');

    const runRecorderCycle = () => {
      if (!shouldBeListeningRef.current || token !== sessionTokenRef.current) return;
      if (!mediaStreamRef.current?.active) {
        setMicPhase('idle');
        return;
      }

      hasSpokenRef.current = false;
      speechStreakFramesRef.current = 0;
      peakRmsRef.current = 0;
      recorderStartedAtRef.current = performance.now();
      lastSpeechAtRef.current = performance.now();
      audioChunksRef.current = [];

      const mimeType = pickSupportedRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(mediaStreamRef.current, { mimeType })
          : new MediaRecorder(mediaStreamRef.current);
      } catch {
        try {
          recorder = new MediaRecorder(mediaStreamRef.current);
        } catch (err) {
          console.error('[SYNO MediaRecorder] failed to initialize:', err);
          shouldBeListeningRef.current = false;
          setMicPhase('idle');
          onRecErrRef.current?.('Audio recording is not supported on this browser.');
          return;
        }
      }

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }
        stopMeter();

        if (discardRecordingRef.current || token !== sessionTokenRef.current) {
          audioChunksRef.current = [];
          setMicPhase('idle');
          return;
        }

        const recordedType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: recordedType });
        audioChunksRef.current = [];
        console.log(
          `[SYNO MediaRecorder] stopped: size=${blob.size} bytes, type=${blob.type}, hasSpoken=${hasSpokenRef.current}, peakRms=${peakRmsRef.current.toFixed(4)}`,
        );

        // If user stayed silent for the whole cycle and we're still listening, silently restart cycle
        const analyserWorked = Boolean(analyser && peakRmsRef.current > 0);
        if (!hasSpokenRef.current && analyserWorked && peakRmsRef.current < 0.014) {
          if (shouldBeListeningRef.current && token === sessionTokenRef.current) {
            console.log('[SYNO MediaRecorder] silent window — cycling listener cleanly');
            runRecorderCycle();
          } else {
            setMicPhase('idle');
          }
          return;
        }

        if (blob.size < 350) {
          if (shouldBeListeningRef.current && token === sessionTokenRef.current) {
            runRecorderCycle();
          } else {
            setMicPhase('idle');
          }
          return;
        }

        shouldBeListeningRef.current = false;
        setMicPhase('transcribing');
        setInterimText('Transcribing speech…');

        try {
          const base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = typeof reader.result === 'string' ? reader.result : '';
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
            reader.readAsDataURL(blob);
          });

          if (!base64Data || token !== sessionTokenRef.current) {
            setInterimText('');
            setMicPhase('idle');
            return;
          }

          const abortCtrl = new AbortController();
          transcribeAbortRef.current = abortCtrl;

          console.log(
            `[SYNO /api/transcribe] posting base64 len=${base64Data.length}, mimeType=${blob.type || 'audio/webm'}`,
          );

          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audio: base64Data,
              mimeType: blob.type || 'audio/webm',
              language: languageRef.current,
            }),
            signal: abortCtrl.signal,
          });
          transcribeAbortRef.current = null;

          if (token !== sessionTokenRef.current) {
            setInterimText('');
            setMicPhase('idle');
            return;
          }

          const rawText = await res.text();
          let data: { transcript?: string; error?: string } = {};
          try {
            data = JSON.parse(rawText) as { transcript?: string; error?: string };
          } catch {
            throw new Error(`Transcription server error (${res.status}).`);
          }

          console.log('[SYNO /api/transcribe] response status:', res.status, 'payload:', data);
          setInterimText('');
          setMicPhase('idle');

          if (!res.ok) {
            onRecErrRef.current?.(data.error || `Speech transcription failed (${res.status}).`);
            return;
          }

          const transcript = (data.transcript || '').trim();
          if (transcript) {
            onFinalRef.current(transcript);
          } else {
            onNoSpeechRef.current?.();
          }
        } catch (err) {
          transcribeAbortRef.current = null;
          setInterimText('');
          setMicPhase('idle');
          if ((err as Error)?.name === 'AbortError' || token !== sessionTokenRef.current) {
            return;
          }
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Network error during audio transcription.';
          console.warn('[SYNO /api/transcribe] error:', msg);
          onRecErrRef.current?.(msg);
        }
      };

      try {
        recorder.start(250);
        console.log('[SYNO MediaRecorder] started with mimeType:', recorder.mimeType || 'default');
        setMicPhase('listening');
        setPermissionState('granted');
      } catch (err) {
        console.error('[SYNO MediaRecorder] recorder.start failed:', err);
        shouldBeListeningRef.current = false;
        setMicPhase('idle');
        onRecErrRef.current?.('Could not start audio recording on this device.');
        return;
      }

      // Real-time RMS Voice Activity Detection (VAD) + audio level meter
      if (analyser) {
        const timeData = new Uint8Array(analyser.fftSize);
        const tick = () => {
          if (
            !shouldBeListeningRef.current ||
            mediaRecorderRef.current !== recorder ||
            token !== sessionTokenRef.current
          ) {
            setAudioLevel(0);
            return;
          }

          analyser.getByteTimeDomainData(timeData);
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const sample = (timeData[i] - 128) / 128;
            sumSq += sample * sample;
          }
          const rms = Math.sqrt(sumSq / timeData.length);
          if (rms > peakRmsRef.current) peakRmsRef.current = rms;

          const normalized = Math.min(1, rms * 6.5);
          setAudioLevel((prev) => prev * 0.4 + normalized * 0.6);

          const now = performance.now();
          const speechThreshold = 0.022;
          const sustainThreshold = 0.016;

          if (rms > speechThreshold) {
            speechStreakFramesRef.current += 1;
            lastSpeechAtRef.current = now;
            if (!hasSpokenRef.current && speechStreakFramesRef.current >= 4) {
              hasSpokenRef.current = true;
              setMicPhase('recording');
              console.log('[SYNO MediaRecorder] speech detected — recording active');
            }
          } else if (hasSpokenRef.current && rms > sustainThreshold) {
            lastSpeechAtRef.current = now;
          } else {
            speechStreakFramesRef.current = Math.max(0, speechStreakFramesRef.current - 1);
          }

          const elapsedTotal = now - recorderStartedAtRef.current;
          const silenceElapsed = now - lastSpeechAtRef.current;

          if (hasSpokenRef.current) {
            if (silenceElapsed >= silenceSubmitMsRef.current || elapsedTotal >= 18_000) {
              console.log(
                `[SYNO MediaRecorder] finalizing recording (silence=${Math.round(silenceElapsed)}ms, total=${Math.round(elapsedTotal)}ms)`,
              );
              stopMediaRecorder(false);
              return;
            }
          } else if (elapsedTotal >= 9500) {
            // Cycle silently if user hasn't spoken yet so audio chunks don't grow unbounded
            stopMediaRecorder(false);
            return;
          }

          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        // Fallback safety timer if AudioContext analyser wasn't available
        setMicPhase('recording');
        hasSpokenRef.current = true;
        silenceTimerRef.current = window.setTimeout(() => {
          if (shouldBeListeningRef.current && mediaRecorderRef.current === recorder) {
            stopMediaRecorder(false);
          }
        }, 6000);
      }
    };

    runRecorderCycle();
  }, [ensureMicAnalyser, stopBargeInMonitor, stopListening, stopMediaRecorder, stopMeter, stopWakeWord]);

  const startDesktopMeter = useCallback(async () => {
    const analyser = await ensureMicAnalyser();
    if (!analyser) return;
    stopMeter();

    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!shouldBeListeningRef.current) {
        setAudioLevel(0);
        return;
      }
      analyser.getByteFrequencyData(data);
      let sum = 0;
      const bins = Math.min(data.length, 48);
      for (let i = 0; i < bins; i++) {
        sum += data[i];
      }
      const normalized = Math.min(1, sum / (bins * 115));
      setAudioLevel((prev) => prev * 0.45 + normalized * 0.55);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [ensureMicAnalyser, stopMeter]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || forceMediaRecorderRef.current) {
      void startMediaRecorderFallback();
      return;
    }

    stopWakeWord();
    stopBargeInMonitor();
    stopListening(true);

    const token = ++sessionTokenRef.current;
    finalBufferRef.current = '';
    latestInterimRef.current = '';
    submittedRef.current = false;
    shouldBeListeningRef.current = true;
    consecutiveEmptyRestartsRef.current = 0;

    const launchRecognition = () => {
      if (!shouldBeListeningRef.current || submittedRef.current || token !== sessionTokenRef.current) {
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        shouldBeListeningRef.current = false;
        setMicPhase('idle');
        stopMeter();
        return;
      }

      const recognition = new Ctor();
      recognition.lang = getRecognitionLocale(languageRef.current);
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (!shouldBeListeningRef.current || token !== sessionTokenRef.current) return;
        console.log('[SYNO Voice] SpeechRecognition started');
        setMicPhase('listening');
        setPermissionState('granted');
        void startDesktopMeter();
      };

      recognition.onresult = (event) => {
        if (!shouldBeListeningRef.current || submittedRef.current || token !== sessionTokenRef.current) {
          return;
        }

        let finalText = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const piece = result[0]?.transcript ?? '';
          if (result.isFinal) finalText += piece + ' ';
          else interim += piece;
        }

        finalBufferRef.current = finalText.trim();
        latestInterimRef.current = interim.trim();
        const combined = (finalBufferRef.current + ' ' + latestInterimRef.current).trim();
        if (combined.length > 0) {
          consecutiveEmptyRestartsRef.current = 0;
          setMicPhase('recording');
        }
        setInterimText(combined);

        clearSilenceTimer();
        if (combined.length > 0) {
          const waitMs =
            interim.trim().length === 0
              ? Math.min(820, silenceSubmitMsRef.current)
              : silenceSubmitMsRef.current;
          silenceTimerRef.current = window.setTimeout(() => {
            commitTranscript();
          }, waitMs);
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'aborted' || event.error === 'no-speech') return;
        console.warn('[SYNO Voice] SpeechRecognition error:', event.error);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          if (event.error === 'service-not-allowed') {
            // Switch automatically to MediaRecorder when browser SpeechRecognition service is blocked
            forceMediaRecorderRef.current = true;
            void startMediaRecorderFallback();
            return;
          }
          setPermissionState('denied');
          shouldBeListeningRef.current = false;
          clearListenRestartTimer();
          setMicPhase('idle');
          stopMeter();
          onPermErrRef.current?.(
            'Microphone permission is blocked. Enable microphone access in browser settings.',
          );
          return;
        }
        if (event.error === 'audio-capture' || event.error === 'network') {
          // Fall back automatically to MediaRecorder + /api/transcribe
          console.log('[SYNO Voice] Switching to MediaRecorder fallback after error:', event.error);
          forceMediaRecorderRef.current = true;
          void startMediaRecorderFallback();
        }
      };

      recognition.onend = () => {
        clearSilenceTimer();
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        if (submittedRef.current || token !== sessionTokenRef.current) {
          stopMeter();
          return;
        }
        const leftover = (finalBufferRef.current + ' ' + latestInterimRef.current).trim();
        if (leftover && shouldBeListeningRef.current) {
          commitTranscript();
          return;
        }
        if (
          shouldBeListeningRef.current &&
          (typeof document === 'undefined' || document.visibilityState === 'visible')
        ) {
          consecutiveEmptyRestartsRef.current += 1;
          // If SpeechRecognition repeatedly ends empty without working, switch to MediaRecorder fallback
          if (consecutiveEmptyRestartsRef.current >= 4) {
            console.log('[SYNO Voice] SpeechRecognition stalled empty — falling back to MediaRecorder');
            forceMediaRecorderRef.current = true;
            void startMediaRecorderFallback();
            return;
          }
          const retryDelayMs = Math.min(900, 180 + consecutiveEmptyRestartsRef.current * 80);
          clearListenRestartTimer();
          listenRestartTimerRef.current = window.setTimeout(() => {
            listenRestartTimerRef.current = null;
            launchRecognition();
          }, retryDelayMs);
          return;
        }
        stopMeter();
        shouldBeListeningRef.current = false;
        setMicPhase('idle');
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        console.warn('[SYNO Voice] SpeechRecognition.start() threw — switching to MediaRecorder');
        forceMediaRecorderRef.current = true;
        void startMediaRecorderFallback();
      }
    };

    launchRecognition();
  }, [
    clearListenRestartTimer,
    clearSilenceTimer,
    commitTranscript,
    startDesktopMeter,
    startMediaRecorderFallback,
    stopBargeInMonitor,
    stopListening,
    stopMeter,
    stopWakeWord,
  ]);

  /** Foreground "Hey SYNO" wake-word listener (pauses automatically when app leaves foreground) */
  const startWakeWord = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || forceMediaRecorderRef.current) return;
    if (shouldBeListeningRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    stopWakeWord();
    wakeModeActiveRef.current = true;

    const launch = () => {
      if (!wakeModeActiveRef.current || shouldBeListeningRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        stopWakeWord();
        return;
      }

      const rec = new Ctor();
      rec.lang = getRecognitionLocale(languageRef.current);
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 2;

      rec.onstart = () => {
        if (wakeModeActiveRef.current) {
          setIsWakeListening(true);
          setPermissionState('granted');
        }
      };

      rec.onresult = (event) => {
        if (!wakeModeActiveRef.current) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          const match = detectWakeWord(text);
          if (match.matched) {
            if (match.remainder.length >= 6 && !result.isFinal) {
              continue;
            }
            stopWakeWord();
            onWakeRef.current(match.remainder);
            return;
          }
        }
      };

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setPermissionState('denied');
          stopWakeWord();
          onPermErrRef.current?.(
            'Microphone permission denied. Allow mic access to use "Hey SYNO" in the foreground.',
          );
        }
      };

      rec.onend = () => {
        setIsWakeListening(false);
        if (wakeModeActiveRef.current && !shouldBeListeningRef.current) {
          clearWakeRestartTimer();
          wakeRestartTimerRef.current = window.setTimeout(launch, 420);
        }
      };

      wakeRecognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        clearWakeRestartTimer();
        wakeRestartTimerRef.current = window.setTimeout(launch, 900);
      }
    };

    launch();
  }, [clearWakeRestartTimer, stopWakeWord]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' && wakeModeActiveRef.current) {
        stopWakeWord();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [stopWakeWord]);

  const startBargeInMonitor = useCallback(
    (onUserStartedSpeaking: () => void) => {
      if (!analyserRef.current || !mediaStreamRef.current?.active) return;
      stopBargeInMonitor();
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      const analyser = analyserRef.current;
      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const timeData = new Uint8Array(analyser.fftSize);
      bargeInStreakRef.current = 0;

      const armAfter = performance.now() + 850;

      const check = () => {
        if (!analyserRef.current || !mediaStreamRef.current?.active) return;
        if (performance.now() >= armAfter) {
          analyser.getByteFrequencyData(freqData);
          analyser.getByteTimeDomainData(timeData);

          let freqEnergy = 0;
          const startBin = 3;
          const endBin = Math.min(freqData.length, 32);
          for (let i = startBin; i < endBin; i++) {
            freqEnergy += freqData[i];
          }
          const freqAvg = freqEnergy / (endBin - startBin);

          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const s = (timeData[i] - 128) / 128;
            sumSq += s * s;
          }
          const rms = Math.sqrt(sumSq / timeData.length);

          if (freqAvg > 56 || rms > 0.055) {
            bargeInStreakRef.current += 1;
            if (bargeInStreakRef.current >= 14) {
              console.log('[SYNO Voice] Barge-in speech detected — interrupting AI playback');
              stopBargeInMonitor();
              onUserStartedSpeaking();
              return;
            }
          } else {
            bargeInStreakRef.current = Math.max(0, bargeInStreakRef.current - 1);
          }
        }
        bargeInRafRef.current = requestAnimationFrame(check);
      };
      bargeInRafRef.current = requestAnimationFrame(check);
    },
    [stopBargeInMonitor],
  );

  useEffect(() => {
    return () => {
      stopWakeWord();
      stopListening(true);
      releaseMicStream();
    };
  }, [releaseMicStream, stopListening, stopWakeWord]);

  return {
    isSupported,
    micPhase,
    isListening,
    isRecording,
    isTranscribing,
    isWakeListening,
    interimText,
    audioLevel,
    permissionState,
    startListening,
    stopListening,
    startWakeWord,
    stopWakeWord,
    commitTranscript,
    startBargeInMonitor,
    stopBargeInMonitor,
    releaseMicStream,
  };
}
