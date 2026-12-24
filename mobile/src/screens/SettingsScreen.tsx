import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import type * as Speech from 'expo-speech';
import type { SynoPreferences, ResponseMode, SpeechLanguage } from '../types';

interface SettingsScreenProps {
  prefs: SynoPreferences;
  voices: Speech.Voice[];
  isWakeListening: boolean;
  onUpdatePrefs: (patch: Partial<SynoPreferences>) => void;
  onClearAll: () => void;
}

export function SettingsScreen({
  prefs,
  voices,
  isWakeListening,
  onUpdatePrefs,
  onClearAll,
}: SettingsScreenProps) {
  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* Wake word section */}
      <View style={styles.section}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.title}>“Hey SYNO” Wake Word</Text>
            <Text style={styles.sub}>
              Listens for “Hey SYNO” while the app is open in the foreground.
              {isWakeListening ? ' (Active)' : ''}
            </Text>
          </View>
          <Switch
            value={prefs.wakeWordEnabled}
            onValueChange={(v) => onUpdatePrefs({ wakeWordEnabled: v })}
            trackColor={{ false: '#263046', true: '#6D28D9' }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            Foreground only: Android and iOS restrict always-on background microphone listening for standard apps. Wake word pauses automatically when minimized.
          </Text>
        </View>
      </View>

      {/* Response mode */}
      <View style={styles.section}>
        <Text style={styles.title}>Response Mode</Text>
        <View style={styles.segment}>
          {(['quick', 'normal', 'detailed'] as ResponseMode[]).map((m) => (
            <Pressable
              key={m}
              onPress={() => onUpdatePrefs({ mode: m })}
              style={[styles.segBtn, prefs.mode === m && styles.segBtnActive]}
            >
              <Text style={[styles.segText, prefs.mode === m && styles.segTextActive]}>
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Language */}
      <View style={styles.section}>
        <Text style={styles.title}>Speech Language</Text>
        <View style={styles.segment}>
          {(['auto', 'hinglish', 'hindi', 'english'] as SpeechLanguage[]).map((lang) => (
            <Pressable
              key={lang}
              onPress={() => onUpdatePrefs({ language: lang })}
              style={[styles.segBtn, prefs.language === lang && styles.segBtnActive]}
            >
              <Text style={[styles.segText, prefs.language === lang && styles.segTextActive]}>
                {lang.charAt(0).toUpperCase() + lang.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Voice speed */}
      <View style={styles.section}>
        <View style={styles.rowBetween}>
          <Text style={styles.title}>Speaking Speed</Text>
          <Text style={styles.speedValue}>{prefs.speechRate.toFixed(2)}x</Text>
        </View>
        <Slider
          minimumValue={0.75}
          maximumValue={1.4}
          step={0.05}
          value={prefs.speechRate}
          onValueChange={(v) => onUpdatePrefs({ speechRate: Number(v.toFixed(2)) })}
          minimumTrackTintColor="#7C3AED"
          maximumTrackTintColor="#243049"
          thumbTintColor="#A78BFA"
        />
      </View>

      {/* Preferred voice */}
      {voices.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.title}>Voice (Hindi / English)</Text>
          <View style={styles.voiceList}>
            <Pressable
              onPress={() => onUpdatePrefs({ preferredVoiceIdentifier: '' })}
              style={[
                styles.voiceItem,
                prefs.preferredVoiceIdentifier === '' && styles.voiceItemActive,
              ]}
            >
              <Text style={styles.voiceName}>Automatic (match language)</Text>
            </Pressable>
            {voices.slice(0, 8).map((voice) => (
              <Pressable
                key={voice.identifier}
                onPress={() => onUpdatePrefs({ preferredVoiceIdentifier: voice.identifier })}
                style={[
                  styles.voiceItem,
                  prefs.preferredVoiceIdentifier === voice.identifier && styles.voiceItemActive,
                ]}
              >
                <Text style={styles.voiceName}>
                  {voice.name} ({voice.language})
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Toggles */}
      <View style={styles.section}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Continuous Conversation</Text>
            <Text style={styles.sub}>Auto-listen after SYNO AI finishes speaking</Text>
          </View>
          <Switch
            value={prefs.continuousMode}
            onValueChange={(v) => onUpdatePrefs({ continuousMode: v })}
            trackColor={{ false: '#263046', true: '#4F46E5' }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.rowBetween, { marginTop: 14 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Mute Voice Output</Text>
            <Text style={styles.sub}>Display text responses silently</Text>
          </View>
          <Switch
            value={prefs.voiceMuted}
            onValueChange={(v) => onUpdatePrefs({ voiceMuted: v })}
            trackColor={{ false: '#263046', true: '#E11D48' }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>

      {/* Local Storage */}
      <View style={styles.section}>
        <Text style={styles.title}>Device-Only History</Text>
        <Text style={styles.sub}>
          Stored locally using AsyncStorage. No login, no database, and no cloud chat history.
        </Text>
        <Pressable onPress={onClearAll} style={styles.dangerBtn}>
          <Text style={styles.dangerText}>Clear all local conversations</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, gap: 18, paddingBottom: 32 },
  section: {
    gap: 10,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  sub: { color: '#8A99B3', fontSize: 12, marginTop: 2, lineHeight: 18 },
  notice: {
    backgroundColor: '#0E152A',
    borderWidth: 1,
    borderColor: 'rgba(129,140,248,0.22)',
    borderRadius: 12,
    padding: 12,
  },
  noticeText: { color: '#A5B4D4', fontSize: 12, lineHeight: 18 },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#0C1224',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  segBtnActive: { backgroundColor: '#252B5C' },
  segText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  segTextActive: { color: '#FFFFFF' },
  speedValue: { color: '#A5B4FC', fontSize: 13, fontWeight: '700' },
  voiceList: { gap: 6 },
  voiceItem: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#0C1224',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  voiceItemActive: {
    backgroundColor: '#232856',
    borderColor: 'rgba(129,140,248,0.5)',
  },
  voiceName: { color: '#E2E8F0', fontSize: 13 },
  dangerBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(244,63,94,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.35)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dangerText: { color: '#FECDD3', fontSize: 13, fontWeight: '600' },
});
