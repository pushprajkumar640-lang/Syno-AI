import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSynoVoice } from './src/hooks/useSynoVoice';
import { ChatScreen } from './src/screens/ChatScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { VoiceScreen } from './src/screens/VoiceScreen';
import { streamSynoChat } from './src/services/api';
import {
  createThread,
  DEFAULT_PREFS,
  loadConversations,
  loadPreferences,
  makeThreadTitle,
  saveConversations,
  savePreferences,
} from './src/services/storage';
import type {
  AppTab,
  AssistantPhase,
  ChatMessage,
  ConversationThread,
  HistoryTurn,
  SynoPreferences,
} from './src/types';
import { detectTextLanguage, extractSpeakableSentence } from './src/utils/language';

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function SynoApp() {
  const [prefs, setPrefs] = useState<SynoPreferences>(DEFAULT_PREFS);
  const [threads, setThreads] = useState<ConversationThread[]>([createThread()]);
  const [activeThreadId, setActiveThreadId] = useState('');
  const [activeTab, setActiveTab] = useState<AppTab>('voice');
  const [isThinking, setIsThinking] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState('');
  const [hydrated, setHydrated] = useState(false);

  const cancelStreamRef = useRef<(() => void) | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const activeThreadIdRef = useRef(activeThreadId);
  activeThreadIdRef.current = activeThreadId;
  const isThinkingRef = useRef(isThinking);
  isThinkingRef.current = isThinking;

  useEffect(() => {
    void Promise.all([loadPreferences(), loadConversations()]).then(([p, t]) => {
      setPrefs(p);
      setThreads(t);
      setActiveThreadId(t[0].id);
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (hydrated) void savePreferences(prefs);
  }, [hydrated, prefs]);

  useEffect(() => {
    if (hydrated) void saveConversations(threads);
  }, [hydrated, threads]);

  const updatePrefs = useCallback((patch: Partial<SynoPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateActiveMessages = useCallback(
    (updater: (prev: ChatMessage[]) => ChatMessage[], titleCandidate?: string) => {
      const targetId = activeThreadIdRef.current;
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== targetId) return t;
          return {
            ...t,
            title:
              t.title === 'New conversation' && titleCandidate
                ? makeThreadTitle(titleCandidate)
                : t.title,
            updatedAt: Date.now(),
            messages: updater(t.messages),
          };
        }),
      );
    },
    [],
  );

  const sendQuestionRef = useRef<(text: string) => void>(() => {});
  const startActiveRef = useRef<() => Promise<void>>(async () => {});
  const startWakeRef = useRef<() => Promise<void>>(async () => {});

  const voice = useSynoVoice({
    language: prefs.language,
    speechRate: prefs.speechRate,
    voiceMuted: prefs.voiceMuted,
    preferredVoiceIdentifier: prefs.preferredVoiceIdentifier,
    wakeWordEnabled: prefs.wakeWordEnabled,
    onFinalTranscript: (text) => sendQuestionRef.current(text),
    onWakeWordDetected: (remainder) => {
      setActiveError(null);
      setActiveTab('voice');
      if (remainder.length >= 2) {
        sendQuestionRef.current(remainder);
      } else {
        void startActiveRef.current();
      }
    },
    onSpeechQueueFinished: () => {
      if (isThinkingRef.current) return;
      if (prefsRef.current.continuousMode) {
        setTimeout(() => void startActiveRef.current(), 350);
      } else if (prefsRef.current.wakeWordEnabled) {
        setTimeout(() => void startWakeRef.current(), 450);
      }
    },
    onError: (msg) => {
      setActiveError(msg);
      updatePrefs({ wakeWordEnabled: false, continuousMode: false });
    },
  });

  startActiveRef.current = voice.startActiveListening;
  startWakeRef.current = voice.startWakeListening;

  const sendQuestion = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      cancelStreamRef.current?.();
      cancelStreamRef.current = null;
      voice.stopRecognition();
      voice.stopSpeech();
      setActiveError(null);
      setLastQuery(text);

      const currentThread =
        threadsRef.current.find((t) => t.id === activeThreadIdRef.current) ?? threadsRef.current[0];
      const history: HistoryTurn[] = (currentThread?.messages ?? [])
        .filter((m) => !m.error && !m.isStreaming && m.text.trim().length > 0)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      const assistantId = makeId();
      updateActiveMessages(
        (prev) => [
          ...prev,
          { id: makeId(), role: 'user', text, timestamp: Date.now() },
          {
            id: assistantId,
            role: 'assistant',
            text: '',
            timestamp: Date.now(),
            mode: prefsRef.current.mode,
            isStreaming: true,
          },
        ],
        text,
      );

      setIsThinking(true);
      isThinkingRef.current = true;

      let sentenceBuffer = '';
      let fullText = '';
      let streamStartedTts = false;

      cancelStreamRef.current = streamSynoChat({
        message: text,
        mode: prefsRef.current.mode,
        language: prefsRef.current.language,
        history,
        onDelta: (chunk, firstTokenMs) => {
          fullText += chunk;
          sentenceBuffer += chunk;
          setIsThinking(false);
          isThinkingRef.current = false;

          updateActiveMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, text: fullText, firstTokenMs, isStreaming: true }
                : m,
            ),
          );

          if (!prefsRef.current.voiceMuted) {
            if (!streamStartedTts) {
              streamStartedTts = true;
              voice.beginSpeechStream();
            }
            let extracted = extractSpeakableSentence(sentenceBuffer);
            while (extracted.sentence) {
              voice.enqueueSpeechChunk(extracted.sentence);
              sentenceBuffer = extracted.rest;
              extracted = extractSpeakableSentence(sentenceBuffer);
            }
          }
        },
        onDone: (payload) => {
          const finalText = payload.text || fullText.trim();
          setIsThinking(false);
          isThinkingRef.current = false;
          cancelStreamRef.current = null;

          updateActiveMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    text: finalText,
                    latencyMs: payload.latencyMs,
                    firstTokenMs: payload.firstTokenMs,
                    detectedLang: payload.detectedLang ?? detectTextLanguage(finalText),
                    isStreaming: false,
                  }
                : m,
            ),
          );

          if (!prefsRef.current.voiceMuted && finalText) {
            if (!streamStartedTts) voice.beginSpeechStream();
            if (sentenceBuffer.trim()) voice.enqueueSpeechChunk(sentenceBuffer.trim());
            voice.endSpeechStream();
          } else if (prefsRef.current.continuousMode) {
            setTimeout(() => void startActiveRef.current(), 350);
          } else if (prefsRef.current.wakeWordEnabled) {
            setTimeout(() => void startWakeRef.current(), 450);
          }
        },
        onError: (errMsg) => {
          setIsThinking(false);
          isThinkingRef.current = false;
          cancelStreamRef.current = null;
          voice.stopSpeech();
          setActiveError(errMsg);
          updateActiveMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: '', isStreaming: false, error: errMsg } : m,
            ),
          );
        },
      });
    },
    [updateActiveMessages, voice],
  );

  sendQuestionRef.current = sendQuestion;

  const stopAll = useCallback(() => {
    cancelStreamRef.current?.();
    cancelStreamRef.current = null;
    setIsThinking(false);
    isThinkingRef.current = false;
    voice.stopRecognition();
    voice.stopSpeech();
  }, [voice]);

  const handleOrbPress = useCallback(() => {
    setActiveError(null);
    if (voice.isListening) {
      voice.stopRecognition();
      if (voice.interimText.trim()) sendQuestion(voice.interimText.trim());
      return;
    }
    if (isThinking) {
      stopAll();
      return;
    }
    // Interrupt speaking and listen immediately
    voice.stopSpeech();
    void voice.startActiveListening();
  }, [isThinking, sendQuestion, stopAll, voice]);

  useEffect(() => {
    if (prefs.wakeWordEnabled && !voice.isListening && !voice.isSpeaking && !isThinking && hydrated) {
      void voice.startWakeListening();
    } else if (!prefs.wakeWordEnabled && voice.isWakeListening) {
      voice.stopRecognition();
    }
  }, [hydrated, isThinking, prefs.wakeWordEnabled, voice]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [activeThreadId, threads],
  );
  const messages = activeThread?.messages ?? [];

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

  const phase: AssistantPhase = voice.isListening
    ? 'listening'
    : isThinking
      ? 'thinking'
      : voice.isPaused
        ? 'paused'
        : voice.isSpeaking
          ? 'speaking'
          : activeError
            ? 'error'
            : voice.isWakeListening
              ? 'wake-listening'
              : 'idle';

  const statusText =
    phase === 'listening'
      ? 'Listening…'
      : phase === 'thinking'
        ? 'Thinking…'
        : phase === 'speaking'
          ? 'Speaking…'
          : phase === 'paused'
            ? 'Paused'
            : phase === 'wake-listening'
              ? 'Say “Hey SYNO” (foreground)'
              : phase === 'error'
                ? activeError?.toLowerCase().includes('permission') ||
                  activeError?.toLowerCase().includes('microphone')
                  ? 'Microphone permission required'
                  : activeError?.toLowerCase().includes('network')
                    ? 'Connection error'
                    : 'Unable to complete request'
                : 'Tap orb to speak';

  return (
    <LinearGradient colors={['#060913', '#0B1024', '#060913']} style={styles.gradient}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.brand}>SYNO AI</Text>
          <Text style={styles.headerHint}>
            {prefs.wakeWordEnabled ? 'Hey SYNO On' : 'Local Mode'}
          </Text>
        </View>

        {/* Active Screen */}
        <View style={styles.body}>
          {activeTab === 'voice' && (
            <VoiceScreen
              phase={phase}
              statusText={statusText}
              interimText={voice.interimText}
              latestUser={latestUser}
              latestAssistant={latestAssistant}
              volume={voice.volume}
              mode={prefs.mode}
              language={prefs.language}
              speechRate={prefs.speechRate}
              voiceMuted={prefs.voiceMuted}
              isSpeaking={voice.isSpeaking}
              isPaused={voice.isPaused}
              wakeWordEnabled={prefs.wakeWordEnabled}
              activeError={activeError}
              onModeChange={(m) => updatePrefs({ mode: m })}
              onOrbPress={handleOrbPress}
              onStop={stopAll}
              onPauseResume={() => (voice.isPaused ? voice.resumeSpeech() : voice.pauseSpeech())}
              onToggleMuteVoice={() => {
                const next = !prefs.voiceMuted;
                if (next) voice.stopSpeech();
                updatePrefs({ voiceMuted: next });
              }}
              onToggleWakeWord={() => updatePrefs({ wakeWordEnabled: !prefs.wakeWordEnabled })}
              onRetry={() => lastQuery && sendQuestion(lastQuery)}
            />
          )}

          {activeTab === 'chat' && (
            <ChatScreen
              threads={threads}
              activeThreadId={activeThread.id}
              isThinking={isThinking}
              onSelectThread={setActiveThreadId}
              onNewThread={() => {
                stopAll();
                const fresh = createThread();
                setThreads((prev) => [fresh, ...prev].slice(0, 25));
                setActiveThreadId(fresh.id);
              }}
              onClearThread={() => {
                stopAll();
                updateActiveMessages(() => []);
              }}
              onDeleteThread={(id) => {
                setThreads((prev) => {
                  const rest = prev.filter((t) => t.id !== id);
                  if (rest.length === 0) {
                    const fresh = createThread();
                    setActiveThreadId(fresh.id);
                    return [fresh];
                  }
                  if (activeThreadId === id) setActiveThreadId(rest[0].id);
                  return rest;
                });
              }}
              onReplay={(msg) => voice.speakFull(msg.text)}
              onSendText={sendQuestion}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsScreen
              prefs={prefs}
              voices={voice.voices}
              isWakeListening={voice.isWakeListening}
              onUpdatePrefs={updatePrefs}
              onClearAll={() => {
                stopAll();
                const fresh = createThread();
                setThreads([fresh]);
                setActiveThreadId(fresh.id);
              }}
            />
          )}
        </View>

        {/* Bottom Tab Bar */}
        <View style={styles.tabBar}>
          {([
            { id: 'voice' as AppTab, label: 'Voice', icon: 'mic' as const },
            { id: 'chat' as AppTab, label: 'Chat', icon: 'chatbubble-ellipses' as const },
            { id: 'settings' as AppTab, label: 'Settings', icon: 'settings' as const },
          ]).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                style={styles.tabItem}
              >
                <Ionicons
                  name={active ? tab.icon : (`${tab.icon}-outline` as typeof tab.icon)}
                  size={22}
                  color={active ? '#A5B4FC' : '#64748B'}
                />
                <Text style={[styles.tabLabel, active && { color: '#A5B4FC' }]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SynoApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  gradient: { flex: 1 },
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  brand: { color: '#E0E7FF', fontSize: 19, fontWeight: '700', letterSpacing: 0.5 },
  headerHint: { color: '#A5B4FC', fontSize: 12, fontWeight: '600' },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    height: 62,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(6,9,19,0.95)',
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabLabel: { color: '#64748B', fontSize: 11, fontWeight: '600' },
});
