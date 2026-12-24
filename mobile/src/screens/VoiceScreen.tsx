import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SynoOrb } from '../components/SynoOrb';
import { Waveform } from '../components/Waveform';
import type { AssistantPhase, ChatMessage, ResponseMode, SpeechLanguage } from '../types';
import { formatLatency } from '../utils/language';

interface VoiceScreenProps {
  phase: AssistantPhase;
  statusText: string;
  interimText: string;
  latestUser: ChatMessage | null;
  latestAssistant: ChatMessage | null;
  volume: number;
  mode: ResponseMode;
  language: SpeechLanguage;
  speechRate: number;
  voiceMuted: boolean;
  isSpeaking: boolean;
  isPaused: boolean;
  wakeWordEnabled: boolean;
  activeError: string | null;
  onModeChange: (mode: ResponseMode) => void;
  onOrbPress: () => void;
  onStop: () => void;
  onPauseResume: () => void;
  onToggleMuteVoice: () => void;
  onToggleWakeWord: () => void;
  onRetry: () => void;
}

export function VoiceScreen({
  phase,
  statusText,
  interimText,
  latestUser,
  latestAssistant,
  volume,
  mode,
  language,
  speechRate,
  voiceMuted,
  isSpeaking,
  isPaused,
  wakeWordEnabled,
  activeError,
  onModeChange,
  onOrbPress,
  onStop,
  onPauseResume,
  onToggleMuteVoice,
  onToggleWakeWord,
  onRetry,
}: VoiceScreenProps) {
  const isBusy =
    phase === 'listening' || phase === 'thinking' || phase === 'speaking' || phase === 'paused';

  return (
    <View style={styles.root}>
      {/* Mode selector */}
      <View style={styles.modeWrap}>
        {(['quick', 'normal', 'detailed'] as ResponseMode[]).map((m) => {
          const active = mode === m;
          return (
            <Pressable
              key={m}
              onPress={() => onModeChange(m)}
              style={[styles.modeBtn, active && styles.modeBtnActive]}
            >
              <Text style={[styles.modeText, active && styles.modeTextActive]}>
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Center Stage */}
      <ScrollView
        contentContainerStyle={styles.center}
        showsVerticalScrollIndicator={false}
      >
        <Text
          style={[
            styles.status,
            phase === 'error'
              ? { color: '#FDA4AF' }
              : phase === 'thinking'
                ? { color: '#C4B5FD' }
                : phase === 'listening' || phase === 'speaking'
                  ? { color: '#93C5FD' }
                  : { color: '#94A3B8' },
          ]}
        >
          {statusText}
        </Text>
        <Text style={styles.meta}>
          {language === 'auto' ? 'Hindi · English · Hinglish' : language}
          {' · '}
          {speechRate.toFixed(2)}x
          {latestAssistant && !latestAssistant.isStreaming && latestAssistant.firstTokenMs
            ? ` · ${formatLatency(latestAssistant.firstTokenMs)}`
            : ''}
        </Text>

        {(interimText || latestUser?.text) && (
          <Text style={styles.transcript}>
            “{interimText || latestUser?.text}”
          </Text>
        )}

        {activeError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{activeError}</Text>
            <Pressable onPress={onRetry} style={styles.retryBtn}>
              <Ionicons name="refresh" size={16} color="#FFE4E6" />
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : latestAssistant ? (
          <Text style={styles.answer}>
            {latestAssistant.text || (phase === 'thinking' ? 'Thinking…' : '')}
          </Text>
        ) : (
          <View style={styles.emptyWrap}>
            <Text style={styles.heroTitle}>Say “Hey SYNO”</Text>
            <Text style={styles.heroSub}>
              Ask naturally in Hindi, English, or Hinglish for fast voice answers.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Bottom Controls */}
      <View style={styles.bottom}>
        <Waveform phase={phase} volume={volume} voiceMuted={voiceMuted} />
        <SynoOrb phase={phase} volume={volume} onPress={onOrbPress} />

        <View style={styles.controlsRow}>
          <Pressable
            onPress={onStop}
            disabled={!isBusy}
            style={[styles.ctrlBtn, !isBusy && styles.ctrlDisabled]}
          >
            <Ionicons name="stop" size={16} color="#E2E8F0" />
            <Text style={styles.ctrlLabel}>Stop</Text>
          </Pressable>

          <Pressable
            onPress={onPauseResume}
            disabled={!isSpeaking && !isPaused}
            style={[styles.ctrlBtn, !isSpeaking && !isPaused && styles.ctrlDisabled]}
          >
            <Ionicons name={isPaused ? 'play' : 'pause'} size={16} color="#E2E8F0" />
            <Text style={styles.ctrlLabel}>{isPaused ? 'Resume' : 'Pause'}</Text>
          </Pressable>

          <Pressable
            onPress={onToggleMuteVoice}
            style={[styles.ctrlBtn, voiceMuted && styles.ctrlMuted]}
          >
            <Ionicons
              name={voiceMuted ? 'volume-mute' : 'volume-high'}
              size={16}
              color={voiceMuted ? '#FECDD3' : '#E2E8F0'}
            />
            <Text style={[styles.ctrlLabel, voiceMuted && { color: '#FECDD3' }]}>
              {voiceMuted ? 'Muted' : 'Mute'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onToggleWakeWord}
            style={[styles.ctrlBtn, wakeWordEnabled && styles.ctrlWake]}
          >
            <Ionicons
              name="headset"
              size={16}
              color={wakeWordEnabled ? '#E9D5FF' : '#E2E8F0'}
            />
            <Text style={[styles.ctrlLabel, wakeWordEnabled && { color: '#E9D5FF' }]}>
              {wakeWordEnabled ? 'Wake On' : 'Wake'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
  modeWrap: {
    flexDirection: 'row',
    backgroundColor: '#0C1224',
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 300,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
  },
  modeBtnActive: { backgroundColor: '#252B5C' },
  modeText: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  modeTextActive: { color: '#FFFFFF' },
  center: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
    gap: 12,
  },
  status: { fontSize: 14, fontWeight: '600' },
  meta: { fontSize: 12, color: '#64748B' },
  transcript: {
    fontSize: 15,
    color: '#A5B4D4',
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: 8,
  },
  answer: {
    fontSize: 22,
    fontWeight: '600',
    color: '#F4F6FF',
    textAlign: 'center',
    lineHeight: 32,
    paddingHorizontal: 4,
  },
  emptyWrap: { alignItems: 'center', gap: 8 },
  heroTitle: { fontSize: 30, fontWeight: '700', color: '#FFFFFF' },
  heroSub: {
    fontSize: 14,
    color: '#8A99B3',
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 290,
  },
  errorBox: {
    backgroundColor: 'rgba(244,63,94,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.35)',
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 10,
  },
  errorText: { color: '#FECDD3', fontSize: 14, textAlign: 'center' },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(244,63,94,0.28)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryText: { color: '#FFE4E6', fontSize: 13, fontWeight: '600' },
  bottom: { alignItems: 'center', gap: 6 },
  controlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  ctrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#0D1326',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  ctrlDisabled: { opacity: 0.35 },
  ctrlMuted: {
    backgroundColor: 'rgba(244,63,94,0.16)',
    borderColor: 'rgba(244,63,94,0.4)',
  },
  ctrlWake: {
    backgroundColor: '#281F54',
    borderColor: 'rgba(167,139,250,0.45)',
  },
  ctrlLabel: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
});
