import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import type { SpeechLanguage } from '../types';
import {
  cleanTextForSpeech,
  detectTextLanguage,
  detectWakeWord,
  getRecognitionLocale,
  getSpeechLocale,
} from '../utils/language';

interface UseSynoVoiceOptions {
  language: SpeechLanguage;
  speechRate: number;
  voiceMuted: boolean;
  preferredVoiceIdentifier: string;
  wakeWordEnabled: boolean;
  onFinalTranscript: (text: string) => void;
  onWakeWordDetected: (remainder: string) => void;
  onSpeechQueueFinished: () => void;
  onError: (message: string) => void;
}

export function useSynoVoice({
  language,
  speechRate,
  voiceMuted,
  preferredVoiceIdentifier,
  wakeWordEnabled,
  onFinalTranscript,
  onWakeWordDetected,
  onSpeechQueueFinished,
  onError,
}: UseSynoVoiceOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isWakeListening, setIsWakeListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [volume, setVolume] = useState(0);
  const [voices, setVoices] = useState<Speech.Voice[]>([]);

  const modeRef = useRef<'none' | 'active' | 'wake'>('none');
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const transcriptRef = useRef('');
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechQueueRef = useRef<string[]>([]);
  const speakingActiveRef = useRef(false);
  const streamOpenRef = useRef(false);
  const lastPausedTextRef = useRef('');
  const lastDetectedLangRef = useRef<'hi' | 'en' | 'hinglish'>('en');

  useEffect(() => {
    void Speech.getAvailableVoicesAsync()
      .then((list) => setVoices(list.filter((v) => /^(hi|en)/i.test(v.language))))
      .catch(() => {});
  }, []);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (wakeRestartTimerRef.current) {
      clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
  }, []);

  const ensurePermission = useCallback(async (): Promise<boolean> => {
    try {
      const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!result.granted) {
        onError('Microphone or speech recognition permission denied. Enable it in device settings.');
        return false;
      }
      return true;
    } catch {
      onError('Could not request microphone permission on this device.');
      return false;
    }
  }, [onError]);

  const stopRecognition = useCallback(() => {
    clearTimers();
    modeRef.current = 'none';
    setIsListening(false);
    setIsWakeListening(false);
    setVolume(0);
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // ignore
    }
  }, [clearTimers]);

  const stopSpeech = useCallback(() => {
    speechQueueRef.current = [];
    streamOpenRef.current = false;
    speakingActiveRef.current = false;
    lastPausedTextRef.current = '';
    setIsSpeaking(false);
    setIsPaused(false);
    try {
      void Speech.stop();
    } catch {
      // ignore
    }
  }, []);

  const speakNext = useCallback(() => {
    if (voiceMuted || speechQueueRef.current.length === 0) {
      speakingActiveRef.current = false;
      if (!streamOpenRef.current) {
        setIsSpeaking(false);
        setIsPaused(false);
        onSpeechQueueFinished();
      }
      return;
    }

    const raw = speechQueueRef.current.shift()!;
    const clean = cleanTextForSpeech(raw);
    if (!clean) {
      speakNext();
      return;
    }

    const detected =
      language === 'hindi'
        ? 'hi'
        : language === 'hinglish'
          ? 'hinglish'
          : language === 'english'
            ? 'en'
            : detectTextLanguage(clean);

    lastDetectedLangRef.current = detected;
    lastPausedTextRef.current = clean;
    speakingActiveRef.current = true;
    setIsSpeaking(true);
    setIsPaused(false);

    Speech.speak(clean, {
      language: getSpeechLocale(detected),
      voice: preferredVoiceIdentifier || undefined,
      rate: Math.min(1.4, Math.max(0.75, speechRate)),
      pitch: 1.0,
      onDone: () => {
        if (speakingActiveRef.current) {
          speakNext();
        }
      },
      onStopped: () => {
        speakingActiveRef.current = false;
      },
      onError: () => {
        if (speakingActiveRef.current) {
          speakNext();
        }
      },
    });
  }, [language, onSpeechQueueFinished, preferredVoiceIdentifier, speechRate, voiceMuted]);

  const beginSpeechStream = useCallback(() => {
    stopSpeech();
    streamOpenRef.current = true;
  }, [stopSpeech]);

  const enqueueSpeechChunk = useCallback(
    (sentence: string) => {
      if (voiceMuted) return;
      speechQueueRef.current.push(sentence);
      if (!speakingActiveRef.current) {
        speakNext();
      }
    },
    [speakNext, voiceMuted],
  );

  const endSpeechStream = useCallback(() => {
    streamOpenRef.current = false;
    if (!speakingActiveRef.current && speechQueueRef.current.length === 0) {
      setIsSpeaking(false);
      setIsPaused(false);
      onSpeechQueueFinished();
    }
  }, [onSpeechQueueFinished]);

  const speakFull = useCallback(
    (text: string) => {
      if (voiceMuted) return;
      stopSpeech();
      streamOpenRef.current = false;
      speechQueueRef.current = [text];
      speakNext();
    },
    [speakNext, stopSpeech, voiceMuted],
  );

  const pauseSpeech = useCallback(() => {
    if (!isSpeaking || isPaused) return;
    setIsPaused(true);
    speakingActiveRef.current = false;
    void Speech.pause().catch(() => {
      // Android Speech.pause() is unsupported on some engines; stop cleanly instead
      void Speech.stop();
    });
  }, [isPaused, isSpeaking]);

  const resumeSpeech = useCallback(() => {
    if (!isSpeaking || !isPaused) return;
    setIsPaused(false);
    speakingActiveRef.current = true;
    void Speech.resume().catch(() => {
      if (lastPausedTextRef.current) {
        Speech.speak(lastPausedTextRef.current, {
          language: getSpeechLocale(lastDetectedLangRef.current),
          voice: preferredVoiceIdentifier || undefined,
          rate: Math.min(1.4, Math.max(0.75, speechRate)),
          onDone: () => speakNext(),
        });
      }
    });
  }, [isPaused, isSpeaking, preferredVoiceIdentifier, speakNext, speechRate]);

  const startActiveListening = useCallback(async () => {
    const ok = await ensurePermission();
    if (!ok) return;

    stopSpeech();
    stopRecognition();
    transcriptRef.current = '';
    setInterimText('');
    modeRef.current = 'active';
    setIsListening(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      ExpoSpeechRecognitionModule.start({
        lang: getRecognitionLocale(language),
        interimResults: true,
        continuous: true,
        maxAlternatives: 1,
        volumeChangeEventOptions: { enabled: true, intervalMillis: 120 },
      });
    } catch {
      modeRef.current = 'none';
      setIsListening(false);
      onError('Unable to start speech recognition.');
    }
  }, [ensurePermission, language, onError, stopRecognition, stopSpeech]);

  const startWakeListening = useCallback(async () => {
    if (!wakeWordEnabled) return;
    if (appStateRef.current !== 'active') return;
    if (modeRef.current === 'active') return;

    const ok = await ensurePermission();
    if (!ok) return;

    stopRecognition();
    modeRef.current = 'wake';
    setIsWakeListening(true);

    try {
      ExpoSpeechRecognitionModule.start({
        lang: getRecognitionLocale(language),
        interimResults: true,
        continuous: true,
        maxAlternatives: 2,
      });
    } catch {
      modeRef.current = 'none';
      setIsWakeListening(false);
    }
  }, [ensurePermission, language, stopRecognition, wakeWordEnabled]);

  useSpeechRecognitionEvent('result', (event) => {
    const piece = event.results?.[0]?.transcript ?? '';
    if (!piece) return;

    if (modeRef.current === 'wake') {
      const match = detectWakeWord(piece);
      if (match.matched) {
        if (match.remainder.length >= 6 && !event.isFinal) return;
        stopRecognition();
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onWakeWordDetected(match.remainder);
      }
      return;
    }

    if (modeRef.current === 'active') {
      transcriptRef.current = piece.trim();
      setInterimText(transcriptRef.current);

      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      const waitMs = event.isFinal ? 650 : 1100;
      silenceTimerRef.current = setTimeout(() => {
        const finalText = transcriptRef.current.trim();
        stopRecognition();
        setInterimText('');
        transcriptRef.current = '';
        if (finalText) {
          onFinalTranscript(finalText);
        }
      }, waitMs);
    }
  });

  useSpeechRecognitionEvent('volumechange', (event) => {
    if (modeRef.current === 'active') {
      setVolume(Math.max(0, event.value ?? 0));
    }
  });

  useSpeechRecognitionEvent('end', () => {
    if (modeRef.current === 'active') {
      const leftover = transcriptRef.current.trim();
      stopRecognition();
      setInterimText('');
      transcriptRef.current = '';
      if (leftover) onFinalTranscript(leftover);
    } else if (modeRef.current === 'wake' && wakeWordEnabled && appStateRef.current === 'active') {
      setIsWakeListening(false);
      wakeRestartTimerRef.current = setTimeout(() => {
        void startWakeListening();
      }, 450);
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    if (event.error === 'not-allowed') {
      stopRecognition();
      onError('Microphone permission denied. Please enable it in system settings.');
    }
  });

  // Automatically pause foreground wake-word listener when app enters background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState !== 'active' && modeRef.current === 'wake') {
        stopRecognition();
      } else if (nextState === 'active' && wakeWordEnabled && !isSpeaking && modeRef.current === 'none') {
        void startWakeListening();
      }
    });
    return () => sub.remove();
  }, [isSpeaking, startWakeListening, stopRecognition, wakeWordEnabled]);

  useEffect(() => {
    return () => {
      stopRecognition();
      stopSpeech();
    };
  }, [stopRecognition, stopSpeech]);

  return {
    isListening,
    isWakeListening,
    isSpeaking,
    isPaused,
    interimText,
    volume,
    voices,
    startActiveListening,
    startWakeListening,
    stopRecognition,
    beginSpeechStream,
    enqueueSpeechChunk,
    endSpeechStream,
    speakFull,
    pauseSpeech,
    resumeSpeech,
    stopSpeech,
  };
}
