import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ConversationThread, SynoPreferences } from '../types';

const PREFS_KEY = 'syno_mobile_prefs_v1';
const THREADS_KEY = 'syno_mobile_threads_v1';
const MAX_THREADS = 25;

export const DEFAULT_PREFS: SynoPreferences = {
  mode: 'quick',
  language: 'auto',
  speechRate: 1.0,
  voiceMuted: false,
  preferredVoiceIdentifier: '',
  wakeWordEnabled: false,
  continuousMode: false,
};

export function createThread(title = 'New conversation'): ConversationThread {
  const now = Date.now();
  return {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function makeThreadTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New conversation';
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

export async function loadPreferences(): Promise<SynoPreferences> {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<SynoPreferences>;
    return {
      mode: parsed.mode === 'normal' || parsed.mode === 'detailed' ? parsed.mode : 'quick',
      language:
        parsed.language === 'hindi' ||
        parsed.language === 'hinglish' ||
        parsed.language === 'english'
          ? parsed.language
          : 'auto',
      speechRate:
        typeof parsed.speechRate === 'number' && parsed.speechRate >= 0.75 && parsed.speechRate <= 1.4
          ? parsed.speechRate
          : 1.0,
      voiceMuted: Boolean(parsed.voiceMuted),
      preferredVoiceIdentifier:
        typeof parsed.preferredVoiceIdentifier === 'string' ? parsed.preferredVoiceIdentifier : '',
      wakeWordEnabled: Boolean(parsed.wakeWordEnabled),
      continuousMode: Boolean(parsed.continuousMode),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function savePreferences(prefs: SynoPreferences): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export async function loadConversations(): Promise<ConversationThread[]> {
  try {
    const raw = await AsyncStorage.getItem(THREADS_KEY);
    if (!raw) return [createThread()];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [createThread()];
    return parsed.slice(0, MAX_THREADS) as ConversationThread[];
  } catch {
    return [createThread()];
  }
}

export async function saveConversations(threads: ConversationThread[]): Promise<void> {
  try {
    const trimmed = threads.slice(0, MAX_THREADS).map((t) => ({
      ...t,
      messages: t.messages.filter((m) => !m.isStreaming).slice(-60),
    }));
    await AsyncStorage.setItem(THREADS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}
