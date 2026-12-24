import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Headphones,
  Menu,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChatView } from './components/ChatView';
import { Sidebar } from './components/Sidebar';
import { SynoOrb } from './components/SynoOrb';
import { SettingsView } from './components/SettingsView';
import { VoiceWaveform } from './components/VoiceWaveform';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis';
import { useVoiceRecognition } from './hooks/useVoiceRecognition';
import type {
  AccentTheme,
  AppTab,
  AssistantPhase,
  ChatMessage,
  ConversationThread,
  HistoryTurn,
  ResponseMode,
  SynoPreferences,
} from './types';
import {
  detectStopPhrase,
  detectTextLanguage,
  extractSpeakableSentence,
  playWakeChime,
} from './utils/language';
import {
  createThread,
  loadConversations,
  loadPreferences,
  makeThreadTitle,
  saveConversations,
  savePreferences,
} from './utils/storage';

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const MODE_MENU_OPTIONS: Array<{ value: ResponseMode; label: string; desc: string }> = [
  { value: 'quick', label: 'Quick', desc: 'Short, instant voice replies' },
  { value: 'normal', label: 'Normal', desc: 'Balanced 3–5 sentence answers' },
  { value: 'detailed', label: 'Detailed', desc: 'Full structured explanations' },
];

const AMBIENT_BLOBS: Record<AccentTheme, { top: string; bottom: string }> = {
  cosmic: { top: 'bg-[#3B82F6]/16', bottom: 'bg-[#7C3AED]/18' },
  ocean: { top: 'bg-[#06B6D4]/15', bottom: 'bg-[#4F46E5]/18' },
  violet: { top: 'bg-[#6366F1]/16', bottom: 'bg-[#A855F7]/20' },
};

export default function App() {
  const initialPrefs = useMemo(() => loadPreferences(), []);
  const initialThreads = useMemo(() => {
    const loaded = loadConversations();
    return loaded.length > 0 ? loaded : [createThread('New conversation')];
  }, []);

  const [prefs, setPrefs] = useState<SynoPreferences>(initialPrefs);
  const [threads, setThreads] = useState<ConversationThread[]>(initialThreads);
  const [activeThreadId, setActiveThreadId] = useState<string>(initialThreads[0].id);
  const [activeTab, setActiveTab] = useState<AppTab>('voice');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [lastUserQuery, setLastUserQuery] = useState('');
  const [wakeBanner, setWakeBanner] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [voiceSessionActive, setVoiceSessionActive] = useState(false);
  const [hasSessionTranscript, setHasSessionTranscript] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const autoListenTimerRef = useRef<number | null>(null);
  const wakeResumeTimerRef = useRef<number | null>(null);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<AppTab>(activeTab);
  activeTabRef.current = activeTab;
  const voiceSessionActiveRef = useRef(voiceSessionActive);
  voiceSessionActiveRef.current = voiceSessionActive;
  const releaseMicRef = useRef<() => void>(() => {});
  const endSessionBannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (activeTab !== 'voice') {
      if (autoListenTimerRef.current !== null) {
        window.clearTimeout(autoListenTimerRef.current);
        autoListenTimerRef.current = null;
      }
      if (voiceSessionActiveRef.current) {
        voiceSessionActiveRef.current = false;
        setVoiceSessionActive(false);
      }
    }
  }, [activeTab]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [modeMenuOpen]);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const activeThreadIdRef = useRef(activeThreadId);
  activeThreadIdRef.current = activeThreadId;
  const isThinkingRef = useRef(isThinking);
  isThinkingRef.current = isThinking;
  const isGeneratingRef = useRef(isGenerating);
  isGeneratingRef.current = isGenerating;

  const startListeningRef = useRef<() => void>(() => {});
  const startWakeWordRef = useRef<() => void>(() => {});
  const sendQuestionRef = useRef<(text: string, retryErrId?: string) => Promise<void>>(
    async () => {},
  );

  // Persist locally on device only (no database, no cloud)
  useEffect(() => {
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    saveConversations(threads);
  }, [threads]);

  const updatePrefs = useCallback((patch: Partial<SynoPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [activeThreadId, threads],
  );
  const messages = activeThread?.messages ?? [];

  const clearTimers = useCallback(() => {
    if (autoListenTimerRef.current !== null) {
      window.clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    if (wakeResumeTimerRef.current !== null) {
      window.clearTimeout(wakeResumeTimerRef.current);
      wakeResumeTimerRef.current = null;
    }
  }, []);

  const scheduleAfterReply = useCallback(() => {
    clearTimers();
    if (isThinkingRef.current || isGeneratingRef.current) return;
    if (voiceSessionActiveRef.current && activeTabRef.current === 'voice') {
      // Acoustic tail guard prevents speaker reverb from echoing back into the mic
      autoListenTimerRef.current = window.setTimeout(() => {
        if (
          !isThinkingRef.current &&
          !isGeneratingRef.current &&
          voiceSessionActiveRef.current &&
          activeTabRef.current === 'voice'
        ) {
          startListeningRef.current();
        }
      }, 450);
    } else if (prefsRef.current.wakeWordEnabled) {
      wakeResumeTimerRef.current = window.setTimeout(() => {
        if (
          !isThinkingRef.current &&
          !isGeneratingRef.current &&
          !voiceSessionActiveRef.current &&
          prefsRef.current.wakeWordEnabled
        ) {
          startWakeWordRef.current();
        }
      }, 450);
    }
  }, [clearTimers]);

  const showTransientBanner = useCallback((msg: string, durationMs = 2400) => {
    if (endSessionBannerTimerRef.current !== null) {
      window.clearTimeout(endSessionBannerTimerRef.current);
      endSessionBannerTimerRef.current = null;
    }
    setWakeBanner(msg);
    endSessionBannerTimerRef.current = window.setTimeout(() => {
      endSessionBannerTimerRef.current = null;
      setWakeBanner((prev) => (prev === msg ? null : prev));
    }, durationMs);
  }, []);

  const tts = useSpeechSynthesis({
    voiceEngine: prefs.voiceEngine,
    language: prefs.language,
    speechRate: prefs.speechRate,
    preferredVoiceURI: prefs.preferredVoiceURI,
    onFinished: () => {
      scheduleAfterReply();
    },
    onError: (msg) => {
      setVoiceNotice(msg);
      window.setTimeout(() => {
        setVoiceNotice((prev) => (prev === msg ? null : prev));
      }, 6000);
    },
  });

  const handlePermissionError = useCallback(
    (msg: string) => {
      voiceSessionActiveRef.current = false;
      setVoiceSessionActive(false);
      releaseMicRef.current();
      setActiveError(msg);
      updatePrefs({ wakeWordEnabled: false, continuousMode: false });
    },
    [updatePrefs],
  );

  const handleRecognitionError = useCallback((msg: string) => {
    voiceSessionActiveRef.current = false;
    setVoiceSessionActive(false);
    clearTimers();
    setActiveError(msg);
  }, [clearTimers]);

  const handleNoSpeech = useCallback(() => {
    if (voiceSessionActiveRef.current && activeTabRef.current === 'voice') {
      showTransientBanner("Didn't catch that — listening…", 1800);
      autoListenTimerRef.current = window.setTimeout(() => {
        if (
          voiceSessionActiveRef.current &&
          activeTabRef.current === 'voice' &&
          !isThinkingRef.current &&
          !isGeneratingRef.current
        ) {
          startListeningRef.current();
        }
      }, 250);
    }
  }, [showTransientBanner]);

  const stopSessionRef = useRef<(banner?: string, sayGoodbye?: boolean) => void>(() => {});

  const handleWakeDetected = useCallback(
    (remainder: string) => {
      playWakeChime();
      tts.primeAudio();
      tts.stop();
      setActiveError(null);
      setActiveTab('voice');

      if (remainder.length >= 2 && detectStopPhrase(remainder)) {
        stopSessionRef.current('Conversation ended', true);
        return;
      }

      voiceSessionActiveRef.current = true;
      setVoiceSessionActive(true);

      if (remainder.length >= 2) {
        showTransientBanner(`Heard “Hey SYNO, ${remainder}”`, 2200);
        void sendQuestionRef.current(remainder);
      } else {
        showTransientBanner('“Hey SYNO” detected — listening…', 2000);
        startListeningRef.current();
      }
    },
    [showTransientBanner, tts],
  );

  const recognition = useVoiceRecognition({
    language: prefs.language,
    silenceSubmitMs: prefs.mode === 'quick' ? 1150 : prefs.mode === 'normal' ? 1350 : 1600,
    onFinalTranscript: (transcript) => {
      if (detectStopPhrase(transcript)) {
        stopSessionRef.current('Conversation ended', true);
        return;
      }
      void sendQuestionRef.current(transcript);
    },
    onWakeWordDetected: handleWakeDetected,
    onPermissionError: handlePermissionError,
    onRecognitionError: handleRecognitionError,
    onNoSpeech: handleNoSpeech,
  });

  startListeningRef.current = recognition.startListening;
  startWakeWordRef.current = recognition.startWakeWord;
  releaseMicRef.current = recognition.releaseMicStream;

  const updateActiveThreadMessages = useCallback(
    (updater: (prev: ChatMessage[]) => ChatMessage[], titleCandidate?: string) => {
      const targetId = activeThreadIdRef.current;
      setThreads((prevThreads) =>
        prevThreads.map((t) => {
          if (t.id !== targetId) return t;
          const nextMessages = updater(t.messages);
          const nextTitle =
            t.title === 'New conversation' && titleCandidate
              ? makeThreadTitle(titleCandidate)
              : t.title;
          return {
            ...t,
            title: nextTitle,
            updatedAt: Date.now(),
            messages: nextMessages,
          };
        }),
      );
    },
    [],
  );

  const sendQuestion = useCallback(
    async (rawText: string, retryTargetErrorId?: string) => {
      const text = rawText.trim();
      if (!text) return;

      clearTimers();
      recognition.stopWakeWord();
      setActiveError(null);
      setLastUserQuery(text);
      setHasSessionTranscript(true);

      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      tts.stop();

      const currentThread =
        threadsRef.current.find((t) => t.id === activeThreadIdRef.current) ?? threadsRef.current[0];
      const baseMsgs = currentThread ? currentThread.messages : [];
      const priorMessages = retryTargetErrorId
        ? baseMsgs.filter((m) => m.id !== retryTargetErrorId)
        : baseMsgs;

      const history: HistoryTurn[] = priorMessages
        .filter((m) => !m.error && !m.isStreaming && m.text.trim().length > 0)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      const userAlreadyPresent =
        retryTargetErrorId !== undefined &&
        priorMessages.length > 0 &&
        priorMessages[priorMessages.length - 1].role === 'user' &&
        priorMessages[priorMessages.length - 1].text === text;

      if (userAlreadyPresent && history.length > 0 && history[history.length - 1].role === 'user') {
        history.pop();
      }

      const userMsgId = makeId();
      const assistantMsgId = makeId();

      updateActiveThreadMessages((prev) => {
        const cleaned = retryTargetErrorId ? prev.filter((m) => m.id !== retryTargetErrorId) : prev;
        const next: ChatMessage[] = userAlreadyPresent
          ? [...cleaned]
          : [
              ...cleaned,
              {
                id: userMsgId,
                role: 'user',
                text,
                timestamp: Date.now(),
                language: prefsRef.current.language,
              },
            ];
        next.push({
          id: assistantMsgId,
          role: 'assistant',
          text: '',
          timestamp: Date.now(),
          mode: prefsRef.current.mode,
          language: prefsRef.current.language,
          isStreaming: true,
        });
        return next;
      }, text);

      setIsThinking(true);
      isThinkingRef.current = true;
      setIsGenerating(true);
      isGeneratingRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;

      let fullText = '';
      let speechBuffer = '';
      let streamTtsStarted = false;
      let firstChunkQueued = false;
      let lockedSpeechLang: 'hi' | 'en' | 'hinglish' | undefined;
      let firstTokenMs: number | undefined;
      let doneLatencyMs: number | undefined;
      let detectedLang: 'hi' | 'en' | 'hinglish' | undefined;
      let errored = false;
      const shouldSpeak = !prefsRef.current.voiceMuted;

      const flushSpeakableSentences = (isFinal: boolean) => {
        if (!streamTtsStarted || prefsRef.current.voiceMuted) return;

        while (true) {
          const threshold = firstChunkQueued ? 190 : 125;
          const { sentence, rest } = extractSpeakableSentence(speechBuffer, threshold);
          if (!sentence) break;
          speechBuffer = rest;
          if (!lockedSpeechLang) {
            lockedSpeechLang =
              prefsRef.current.language === 'hindi'
                ? 'hi'
                : prefsRef.current.language === 'hinglish'
                  ? 'hinglish'
                  : prefsRef.current.language === 'english'
                    ? 'en'
                    : detectTextLanguage(sentence);
          }
          firstChunkQueued = true;
          tts.enqueueChunk(sentence, lockedSpeechLang);
        }

        if (isFinal) {
          const tail = speechBuffer.trim();
          speechBuffer = '';
          if (tail) {
            if (!lockedSpeechLang) {
              lockedSpeechLang = detectedLang ?? detectTextLanguage(tail);
            }
            tts.enqueueChunk(tail, lockedSpeechLang);
          }
          tts.endStream(lockedSpeechLang ?? detectedLang);
        }
      };

      if (shouldSpeak) {
        tts.beginStream();
        streamTtsStarted = true;
      }

      try {
        const response = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            mode: prefsRef.current.mode,
            language: prefsRef.current.language,
            history,
          }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          let errText = 'Could not reach SYNO AI backend. Please try again.';
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson?.error) errText = errJson.error;
          } catch {
            // keep default
          }
          throw new Error(errText);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';

        const processEventBlock = (block: string) => {
          const lines = block.replace(/\r/g, '').split('\n');
          let eventName = 'message';
          let dataRaw = '';
          for (const line of lines) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
          }
          if (!dataRaw || eventName === 'start') return;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataRaw) as Record<string, unknown>;
          } catch {
            return;
          }

          if (eventName === 'delta' && typeof payload.text === 'string') {
            const chunk = payload.text;
            fullText += chunk;
            speechBuffer += chunk;
            if (typeof payload.firstTokenMs === 'number' && firstTokenMs === undefined) {
              firstTokenMs = payload.firstTokenMs;
            }

            setIsThinking(false);
            isThinkingRef.current = false;

            // Start speaking immediately as soon as the first complete sentence/clause is ready
            flushSpeakableSentences(false);

            updateActiveThreadMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, text: fullText, firstTokenMs, isStreaming: true }
                  : m,
              ),
            );
          } else if (eventName === 'done') {
            const doneText = typeof payload.text === 'string' ? payload.text : '';
            if (doneText && doneText.startsWith(fullText) && doneText.length > fullText.length) {
              speechBuffer += doneText.slice(fullText.length);
              fullText = doneText;
            } else if (doneText && !fullText) {
              speechBuffer = doneText;
              fullText = doneText;
            } else if (doneText) {
              fullText = doneText;
            }
            doneLatencyMs =
              typeof payload.latencyMs === 'number' ? payload.latencyMs : undefined;
            if (typeof payload.firstTokenMs === 'number') firstTokenMs = payload.firstTokenMs;
            if (
              payload.detectedLang === 'hi' ||
              payload.detectedLang === 'en' ||
              payload.detectedLang === 'hinglish'
            ) {
              detectedLang = payload.detectedLang;
            }
          } else if (eventName === 'error') {
            errored = true;
            throw new Error(
              typeof payload.message === 'string' ? payload.message : 'AI request failed.',
            );
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          const parts = sseBuffer.split('\n\n');
          sseBuffer = parts.pop() ?? '';
          for (const part of parts) {
            if (part.trim()) processEventBlock(part);
          }
        }
        if (sseBuffer.trim()) processEventBlock(sseBuffer);

        if (!fullText.trim() && !errored) {
          throw new Error('SYNO AI received an empty answer. Please try again.');
        }

        const finalAnswer = fullText.trim();
        const resolvedLang = detectedLang ?? detectTextLanguage(finalAnswer);

        setIsThinking(false);
        isThinkingRef.current = false;
        setIsGenerating(false);
        isGeneratingRef.current = false;

        updateActiveThreadMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text: finalAnswer,
                  latencyMs: doneLatencyMs,
                  firstTokenMs,
                  detectedLang: resolvedLang,
                  isStreaming: false,
                }
              : m,
          ),
        );

        // Flush only the final remaining text chunk and close the streaming TTS queue (no re-speaking)
        if (streamTtsStarted && shouldSpeak && !prefsRef.current.voiceMuted && finalAnswer) {
          if (!lockedSpeechLang) lockedSpeechLang = resolvedLang;
          flushSpeakableSentences(true);
        } else {
          if (streamTtsStarted) tts.stop();
          scheduleAfterReply();
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setIsThinking(false);
          isThinkingRef.current = false;
          setIsGenerating(false);
          isGeneratingRef.current = false;
          if (streamTtsStarted) tts.stop();
          updateActiveThreadMessages((prev) =>
            prev.filter((m) => !(m.id === assistantMsgId && m.text.trim().length === 0)),
          );
          return;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Network error. Please check your connection and retry.';
        setIsThinking(false);
        isThinkingRef.current = false;
        setIsGenerating(false);
        isGeneratingRef.current = false;
        // Stop auto-retry voice loops on API/quota errors so exhausted quotas are never spammed
        voiceSessionActiveRef.current = false;
        setVoiceSessionActive(false);
        setActiveError(message);
        tts.stop();
        updateActiveThreadMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, text: '', isStreaming: false, error: message }
              : m,
          ),
        );
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [clearTimers, recognition, scheduleAfterReply, tts, updateActiveThreadMessages],
  );

  sendQuestionRef.current = sendQuestion;

  // Manage foreground wake-word lifecycle cleanly (yields while active voice session owns mic)
  const startWake = recognition.startWakeWord;
  const stopWake = recognition.stopWakeWord;
  useEffect(() => {
    if (
      prefs.wakeWordEnabled &&
      !voiceSessionActive &&
      recognition.micPhase === 'idle' &&
      !isThinking &&
      !isGenerating &&
      !tts.isSpeaking &&
      !tts.isPaused
    ) {
      startWake();
    } else if (!prefs.wakeWordEnabled || voiceSessionActive) {
      stopWake();
    }
  }, [
    isGenerating,
    isThinking,
    prefs.wakeWordEnabled,
    recognition.micPhase,
    startWake,
    stopWake,
    tts.isPaused,
    tts.isSpeaking,
    voiceSessionActive,
  ]);

  // Enable echo-guarded voice interruption (barge-in) while SYNO is speaking
  const startBargeIn = recognition.startBargeInMonitor;
  const stopBargeIn = recognition.stopBargeInMonitor;
  const stopTts = tts.stop;
  const startMic = recognition.startListening;

  useEffect(() => {
    if (
      (voiceSessionActive || prefs.continuousMode || prefs.wakeWordEnabled) &&
      activeTab === 'voice' &&
      tts.isSpeaking &&
      !tts.isPaused
    ) {
      startBargeIn(() => {
        stopTts();
        clearTimers();
        // Short tail delay after cutting speaker prevents self-echo pickup
        autoListenTimerRef.current = window.setTimeout(() => {
          if (activeTabRef.current === 'voice') {
            startMic();
          }
        }, 120);
      });
    } else {
      stopBargeIn();
    }
  }, [
    activeTab,
    clearTimers,
    prefs.continuousMode,
    prefs.wakeWordEnabled,
    startBargeIn,
    startMic,
    stopBargeIn,
    stopTts,
    tts.isPaused,
    tts.isSpeaking,
    voiceSessionActive,
  ]);

  const endVoiceSession = useCallback(
    (banner = 'Voice mode stopped', sayGoodbye = false) => {
      voiceSessionActiveRef.current = false;
      setVoiceSessionActive(false);
      clearTimers();
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      setIsThinking(false);
      isThinkingRef.current = false;
      setIsGenerating(false);
      isGeneratingRef.current = false;
      recognition.stopListening(true);
      recognition.stopBargeInMonitor();
      recognition.releaseMicStream();

      if (sayGoodbye && !prefsRef.current.voiceMuted) {
        tts.speakFull('Okay, bye! Phir milte hain.');
      } else {
        tts.stop();
      }

      if (banner) {
        showTransientBanner(banner, 2200);
      }
    },
    [clearTimers, recognition, showTransientBanner, tts],
  );

  stopSessionRef.current = endVoiceSession;

  const handleStopAll = useCallback(() => {
    endVoiceSession('Conversation ended', false);
  }, [endVoiceSession]);

  const handleOrbPress = useCallback(() => {
    tts.primeAudio();
    setActiveError(null);

    // Start/Stop toggle: tapping orb while listening/recording/transcribing/thinking stops voice mode
    if (
      recognition.micPhase === 'listening' ||
      recognition.micPhase === 'recording' ||
      recognition.micPhase === 'transcribing' ||
      isThinking ||
      isGenerating
    ) {
      endVoiceSession('Voice mode stopped', false);
      return;
    }

    if (tts.isSpeaking || tts.isPaused) {
      // Interrupt AI speech and immediately resume listening inside the continuous session
      voiceSessionActiveRef.current = true;
      setVoiceSessionActive(true);
      clearTimers();
      tts.stop();
      autoListenTimerRef.current = window.setTimeout(() => {
        if (activeTabRef.current === 'voice' && voiceSessionActiveRef.current) {
          recognition.startListening();
        }
      }, 140);
      return;
    }

    // Idle / Error / Wake-listening -> start real-time two-way voice conversation
    voiceSessionActiveRef.current = true;
    setVoiceSessionActive(true);
    recognition.startListening();
  }, [clearTimers, endVoiceSession, isGenerating, isThinking, recognition, tts]);

  const handleToggleVoiceMute = useCallback(() => {
    setPrefs((prev) => {
      const nextMuted = !prev.voiceMuted;
      if (nextMuted) tts.stop();
      return { ...prev, voiceMuted: nextMuted };
    });
  }, [tts]);

  const handleToggleWakeWord = useCallback(() => {
    tts.primeAudio();
    setActiveError(null);
    setPrefs((prev) => {
      const next = !prev.wakeWordEnabled;
      if (!next) recognition.stopWakeWord();
      return { ...prev, wakeWordEnabled: next };
    });
  }, [recognition, tts]);

  const handleNewThread = useCallback(() => {
    handleStopAll();
    const fresh = createThread('New conversation');
    setThreads((prev) => [fresh, ...prev].slice(0, 25));
    setActiveThreadId(fresh.id);
    setActiveError(null);
    setLastUserQuery('');
  }, [handleStopAll]);

  const handleClearActiveThread = useCallback(() => {
    handleStopAll();
    updateActiveThreadMessages(() => []);
    setActiveError(null);
  }, [handleStopAll, updateActiveThreadMessages]);

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== threadId);
        if (remaining.length === 0) {
          const fresh = createThread('New conversation');
          setActiveThreadId(fresh.id);
          return [fresh];
        }
        if (activeThreadId === threadId) {
          setActiveThreadId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeThreadId],
  );

  const handleClearAllConversations = useCallback(() => {
    handleStopAll();
    const fresh = createThread('New conversation');
    setThreads([fresh]);
    setActiveThreadId(fresh.id);
    setActiveError(null);
    setLastUserQuery('');
  }, [handleStopAll]);

  const handleReplayMessage = useCallback(
    (msg: ChatMessage) => {
      tts.primeAudio();
      recognition.stopListening(true);
      tts.speakFull(msg.text, msg.detectedLang);
    },
    [recognition, tts],
  );

  const handleRetryMessage = useCallback(
    (errorMsgId: string) => {
      tts.primeAudio();
      const idx = messages.findIndex((m) => m.id === errorMsgId);
      let query = lastUserQuery;
      if (idx > 0) {
        for (let i = idx - 1; i >= 0; i--) {
          if (messages[i].role === 'user') {
            query = messages[i].text;
            break;
          }
        }
      }
      if (query) {
        voiceSessionActiveRef.current = true;
        setVoiceSessionActive(true);
        void sendQuestion(query, errorMsgId);
      }
    },
    [lastUserQuery, messages, sendQuestion, tts],
  );

  const latestAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i];
    }
    return null;
  }, [messages]);

  const latestUser = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i];
    }
    return null;
  }, [messages]);

  const phase: AssistantPhase = useMemo(() => {
    if (recognition.micPhase === 'transcribing') return 'transcribing';
    if (recognition.micPhase === 'recording') return 'recording';
    if (recognition.micPhase === 'listening') return 'listening';
    if (tts.isPaused) return 'paused';
    if (tts.isSpeaking) return 'speaking';
    if (isThinking || isGenerating) return 'thinking';
    if (activeError || latestAssistant?.error) return 'error';
    if (recognition.isWakeListening && prefs.wakeWordEnabled) return 'wake-listening';
    return 'idle';
  }, [
    activeError,
    isGenerating,
    isThinking,
    latestAssistant?.error,
    prefs.wakeWordEnabled,
    recognition.isWakeListening,
    recognition.micPhase,
    tts.isPaused,
    tts.isSpeaking,
  ]);

  const isBusy =
    voiceSessionActive ||
    phase === 'listening' ||
    phase === 'recording' ||
    phase === 'transcribing' ||
    phase === 'thinking' ||
    phase === 'speaking' ||
    phase === 'paused';

  const activeModeOption =
    MODE_MENU_OPTIONS.find((opt) => opt.value === prefs.mode) ?? MODE_MENU_OPTIONS[0];
  const ambient = AMBIENT_BLOBS[prefs.accentTheme];

  const voiceStateMeta: { label: string; dotClass: string; textClass: string } =
    phase === 'listening'
      ? {
          label: 'Listening…',
          dotClass: 'bg-[#60A5FA] animate-pulse shadow-[0_0_12px_rgba(96,165,250,0.85)]',
          textClass: 'text-[#DBEAFE]',
        }
      : phase === 'recording'
        ? {
            label: 'Recording…',
            dotClass: 'bg-[#38BDF8] animate-pulse shadow-[0_0_12px_rgba(56,189,248,0.9)]',
            textClass: 'text-[#E0F2FE]',
          }
        : phase === 'transcribing'
          ? {
              label: 'SYNO AI is transcribing…',
              dotClass: 'bg-[#818CF8] animate-pulse shadow-[0_0_12px_rgba(129,140,248,0.85)]',
              textClass: 'text-[#E0E7FF]',
            }
          : phase === 'thinking'
            ? {
                label: 'SYNO AI is thinking…',
                dotClass: 'bg-[#A78BFA] animate-pulse shadow-[0_0_12px_rgba(167,139,250,0.85)]',
                textClass: 'text-[#EDE9FE]',
              }
            : phase === 'speaking'
              ? {
                  label: 'Speaking…',
                  dotClass: 'bg-[#38BDF8] animate-pulse shadow-[0_0_12px_rgba(56,189,248,0.85)]',
                  textClass: 'text-[#E0F2FE]',
                }
              : phase === 'paused'
                ? {
                    label: 'Paused',
                    dotClass: 'bg-slate-400',
                    textClass: 'text-slate-200',
                  }
                : phase === 'error'
                  ? {
                      label: 'Error',
                      dotClass: 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.75)]',
                      textClass: 'text-rose-200',
                    }
                  : phase === 'wake-listening'
                    ? {
                        label: 'Hey SYNO active',
                        dotClass: 'bg-[#818CF8] animate-pulse',
                        textClass: 'text-[#C7D2FE]',
                      }
                    : {
                        label: 'SYNO AI is ready · Tap mic to speak',
                        dotClass: 'bg-slate-500/70',
                        textClass: 'text-[#94A3B8]',
                      };

  const modeDropdown = (
    <div className="relative z-30 shrink-0 w-full flex justify-center">
      <div ref={modeMenuRef} className="relative w-full max-w-[240px]">
        <button
          type="button"
          onClick={() => setModeMenuOpen((prev) => !prev)}
          aria-haspopup="listbox"
          aria-expanded={modeMenuOpen}
          className="w-full flex items-center justify-between gap-2.5 min-h-[40px] px-4 rounded-2xl bg-[#0C1224]/80 hover:bg-[#111A33]/90 backdrop-blur-xl border border-white/[0.1] hover:border-[#818CF8]/40 text-left shadow-[0_8px_24px_rgba(2,6,23,0.4)] transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#818CF8]"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#A5B4FC] shrink-0" />
            <span className="text-xs text-[#8A99B3] shrink-0">Mode:</span>
            <span className="text-xs font-semibold text-white truncate">
              {activeModeOption.label}
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[#94A3B8] shrink-0 transition-transform duration-200 ${
              modeMenuOpen ? 'rotate-180 text-white' : ''
            }`}
          />
        </button>

        {modeMenuOpen && (
          <div
            role="listbox"
            aria-label="Select response mode"
            className="absolute left-0 right-0 mt-2 p-1.5 rounded-2xl bg-[#0B1122]/95 backdrop-blur-2xl border border-white/[0.12] shadow-[0_18px_50px_rgba(2,6,23,0.75)] space-y-1"
          >
            {MODE_MENU_OPTIONS.map((opt) => {
              const selected = prefs.mode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    updatePrefs({ mode: opt.value });
                    setModeMenuOpen(false);
                  }}
                  className={`w-full flex items-start justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-r from-[#2563EB]/25 to-[#7C3AED]/25 text-white border border-[#818CF8]/35'
                      : 'text-[#CBD5E1] hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">{opt.label}</span>
                    <span className="block text-[11px] text-[#8A99B3] mt-0.5">
                      {opt.desc}
                    </span>
                  </span>
                  {selected && (
                    <Check className="w-4 h-4 text-[#A5B4FC] shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex flex-col h-[100dvh] w-full overflow-hidden bg-[#060913] text-[#F4F6FF]">
      {/* Deep navy + accent ambient gradients */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`absolute -top-32 left-1/4 w-[540px] h-[540px] rounded-full ${ambient.top} blur-[130px] transition-colors duration-500`}
        />
        <div
          className={`absolute bottom-[-140px] right-[-80px] w-[520px] h-[520px] rounded-full ${ambient.bottom} blur-[140px] transition-colors duration-500`}
        />
      </div>

      {/* Slide-in Glassmorphic Sidebar */}
      <Sidebar
        open={sidebarOpen}
        activeTab={activeTab}
        conversationCount={threads.length}
        wakeWordEnabled={prefs.wakeWordEnabled}
        onSelectTab={(tab) => setActiveTab(tab)}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Top Header */}
      <header className="relative z-20 flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6 min-h-[56px] border-b border-white/[0.08] bg-[#060913]/85 backdrop-blur-xl shrink-0 pt-safe">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[#E2E8F0] hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#818CF8]"
          >
            <Menu className="w-[18px] h-[18px] sm:w-5 sm:h-5" strokeWidth={1.9} />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('voice')}
            className="flex items-center cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            <span className="font-display text-[17px] sm:text-lg font-bold tracking-tight bg-gradient-to-r from-[#E0E7FF] via-[#A5B4FC] to-[#C4B5FD] bg-clip-text text-transparent">
              SYNO AI
            </span>
          </button>
        </div>

        {/* Wake Word Quick Toggle */}
        <button
          type="button"
          onClick={handleToggleWakeWord}
          className={`inline-flex items-center gap-1.5 sm:gap-2 min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-medium border transition-all duration-200 cursor-pointer whitespace-nowrap shrink-0 ${
            prefs.wakeWordEnabled
              ? 'bg-gradient-to-r from-[#1E2A5E] to-[#361E5F] border-[#A78BFA]/45 text-[#E9D5FF] shadow-[0_4px_18px_rgba(99,102,241,0.22)]'
              : 'bg-[#0D1326] border-white/[0.09] text-[#CBD5E1] hover:border-white/20 hover:text-white'
          }`}
        >
          <Headphones className="w-3.5 h-3.5 shrink-0" />
          <span>{prefs.wakeWordEnabled ? 'Hey SYNO On' : 'Hey SYNO'}</span>
        </button>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'voice' && (
          <section
            aria-label="Voice assistant"
            className="flex-1 min-h-0 w-full flex flex-col items-center justify-between gap-3 px-3 sm:px-8 pt-3 sm:pt-5 pb-safe overflow-hidden"
          >
            {/* Response mode selector */}
            {modeDropdown}

            {/* Voice Stage: State indicator, orb, waveform, and live scrollable answer card */}
            <div className="flex-1 min-h-0 w-full max-w-2xl flex flex-col items-center justify-center gap-3 sm:gap-5 overflow-y-auto syno-scroll py-1">
              <div className="min-h-[26px] flex flex-col items-center justify-center gap-1 text-center shrink-0">
                <div
                  role="status"
                  aria-live="polite"
                  className={`inline-flex items-center gap-2 font-display text-base sm:text-xl font-medium tracking-tight ${voiceStateMeta.textClass}`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${voiceStateMeta.dotClass}`} />
                  <span>{voiceStateMeta.label}</span>
                </div>

                {wakeBanner && (
                  <p className="text-xs sm:text-sm font-medium text-[#A5B4FC]">
                    {wakeBanner}
                  </p>
                )}
              </div>

              <SynoOrb
                phase={phase}
                audioLevel={recognition.audioLevel}
                accentTheme={prefs.accentTheme}
                compact={prefs.compactStage}
                onClick={handleOrbPress}
              />

              <VoiceWaveform
                phase={phase}
                audioLevel={recognition.audioLevel}
                voiceMuted={prefs.voiceMuted}
              />

              {/* Live Transcript + Spoken AI Answer Display */}
              {(recognition.interimText ||
                (hasSessionTranscript && latestAssistant?.text && !latestAssistant?.error)) && (
                <div className="w-full max-w-xl rounded-2xl bg-[#0C1224]/80 border border-white/[0.09] backdrop-blur-xl px-3.5 sm:px-5 py-3 shadow-[0_12px_36px_rgba(2,6,23,0.45)] max-h-[24dvh] sm:max-h-[26dvh] overflow-y-auto syno-scroll space-y-2 shrink-0">
                  {recognition.interimText ? (
                    <p className="text-xs sm:text-sm text-[#A5B4FC] italic leading-relaxed break-words">
                      “{recognition.interimText}”
                    </p>
                  ) : latestUser?.text ? (
                    <p className="text-xs text-[#8A99B3] truncate">
                      You: {latestUser.text}
                    </p>
                  ) : null}

                  {hasSessionTranscript && latestAssistant?.text && !latestAssistant?.error && (
                    <p className="text-sm sm:text-[15px] text-[#E6ECF8] leading-relaxed whitespace-pre-wrap break-words">
                      {latestAssistant.text}
                    </p>
                  )}
                </div>
              )}

              {(activeError || latestAssistant?.error) && (
                <div className="flex flex-col items-center gap-2.5 max-w-sm text-center px-2 shrink-0">
                  <p className="text-xs sm:text-sm text-rose-200 leading-snug break-words">
                    {activeError ?? latestAssistant?.error}
                  </p>
                  {latestAssistant?.error && (
                    <button
                      type="button"
                      onClick={() => handleRetryMessage(latestAssistant.id)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-xs font-medium text-rose-100 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              {voiceNotice && !activeError && !latestAssistant?.error && (
                <p className="text-xs text-[#94A3B8] text-center max-w-xs leading-snug shrink-0">
                  {voiceNotice}
                </p>
              )}
            </div>

            {/* Voice Controls: Stop & Mute (Disconnect button removed; orb also toggles Start/Stop) */}
            <div
              aria-label="Voice controls"
              className="shrink-0 w-full max-w-[280px] sm:max-w-[340px] grid grid-cols-2 gap-2.5 sm:gap-3 mb-2 sm:mb-4"
            >
              <button
                type="button"
                onClick={handleStopAll}
                disabled={!isBusy}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-2xl bg-[#0D1326]/90 border border-white/[0.1] text-xs sm:text-sm font-medium text-[#E2E8F0] hover:bg-[#151D38] active:scale-[0.97] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-all shadow-[0_8px_24px_rgba(2,6,23,0.45)] whitespace-nowrap"
              >
                <Square className="w-4 h-4 fill-current shrink-0" />
                <span>Stop</span>
              </button>

              <button
                type="button"
                onClick={handleToggleVoiceMute}
                aria-pressed={prefs.voiceMuted}
                className={`inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-2xl border text-xs sm:text-sm font-medium active:scale-[0.97] cursor-pointer transition-all shadow-[0_8px_24px_rgba(2,6,23,0.45)] whitespace-nowrap ${
                  prefs.voiceMuted
                    ? 'bg-rose-500/18 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                    : 'bg-[#0D1326]/90 border-white/[0.1] text-[#E2E8F0] hover:bg-[#151D38]'
                }`}
              >
                {prefs.voiceMuted ? (
                  <>
                    <VolumeX className="w-4 h-4 shrink-0" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 shrink-0" />
                    <span>Mute</span>
                  </>
                )}
              </button>
            </div>
          </section>
        )}

        {activeTab === 'chat' && (
          <ChatView
            threads={threads}
            activeThreadId={activeThreadId}
            isThinking={isThinking}
            onSelectThread={(id) => setActiveThreadId(id)}
            onNewThread={handleNewThread}
            onClearActiveThread={handleClearActiveThread}
            onDeleteThread={handleDeleteThread}
            onReplayMessage={handleReplayMessage}
            onRetryMessage={handleRetryMessage}
            onSendMessage={(text) => {
              tts.primeAudio();
              void sendQuestion(text);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            prefs={prefs}
            voices={tts.voices}
            isWakeListening={recognition.isWakeListening}
            permissionState={recognition.permissionState}
            conversationCount={threads.length}
            onUpdatePrefs={updatePrefs}
            onNewConversation={() => {
              handleNewThread();
              setActiveTab('chat');
            }}
            onClearAllConversations={handleClearAllConversations}
          />
        )}
      </main>
    </div>
  );
}
