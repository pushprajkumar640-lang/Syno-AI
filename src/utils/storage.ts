import type { ConversationThread, SynoPreferences } from '../types';

const PREFS_KEY = 'syno_preferences_v2';
const THREADS_KEY = 'syno_conversations_v2';
const MAX_SAVED_THREADS = 25;

export const DEFAULT_PREFS: SynoPreferences = {
  mode: 'quick',
  language: 'auto',
  voiceEngine: 'instant',
  speechRate: 1.0,
  voiceMuted: false,
  preferredVoiceURI: '',
  wakeWordEnabled: false,
  continuousMode: true,
  accentTheme: 'cosmic',
  compactStage: false,
};

export function loadPreferences(): SynoPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<SynoPreferences>;
    return {
      mode: p.mode === 'normal' || p.mode === 'detailed' ? p.mode : 'quick',
      language:
        p.language === 'hindi' || p.language === 'hinglish' || p.language === 'english'
          ? p.language
          : 'auto',
      voiceEngine: p.voiceEngine === 'studio' ? 'studio' : 'instant',
      speechRate:
        typeof p.speechRate === 'number' && p.speechRate >= 0.75 && p.speechRate <= 1.4
          ? p.speechRate
          : 1.0,
      voiceMuted: Boolean(p.voiceMuted),
      preferredVoiceURI: typeof p.preferredVoiceURI === 'string' ? p.preferredVoiceURI : '',
      wakeWordEnabled: Boolean(p.wakeWordEnabled),
      continuousMode: Boolean(p.continuousMode),
      accentTheme:
        p.accentTheme === 'ocean' || p.accentTheme === 'violet' ? p.accentTheme : 'cosmic',
      compactStage: Boolean(p.compactStage),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: SynoPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage quota or unavailable
  }
}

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

export function loadConversations(): ConversationThread[] {
  try {
    const raw = window.localStorage.getItem(THREADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is ConversationThread =>
          t &&
          typeof t.id === 'string' &&
          typeof t.title === 'string' &&
          Array.isArray(t.messages),
      )
      .slice(0, MAX_SAVED_THREADS);
  } catch {
    return [];
  }
}

export function saveConversations(threads: ConversationThread[]): void {
  try {
    const clean = threads.slice(0, MAX_SAVED_THREADS).map((t) => ({
      ...t,
      messages: t.messages.filter((m) => !m.isStreaming).slice(-60),
    }));
    window.localStorage.setItem(THREADS_KEY, JSON.stringify(clean));
  } catch {
    // Storage quota or unavailable
  }
}

export function makeThreadTitle(firstUserMessage: string): string {
  const trimmed = firstUserMessage.replace(/\s+/g, ' ').trim();
  if (!trimmed) return 'New conversation';
  return trimmed.length > 42 ? `${trimmed.slice(0, 42)}…` : trimmed;
}
