export type ResponseMode = 'quick' | 'normal' | 'detailed';

export type SpeechLanguage = 'auto' | 'hinglish' | 'hindi' | 'english';

export type VoiceEngine = 'instant' | 'studio';

export type VoiceGenderFilter = 'auto' | 'hindi' | 'english';

export type AppTab = 'voice' | 'chat' | 'settings';

export type MicPhase = 'idle' | 'listening' | 'recording' | 'transcribing';

export type AssistantPhase =
  | 'idle'
  | 'wake-listening'
  | 'listening'
  | 'recording'
  | 'transcribing'
  | 'thinking'
  | 'speaking'
  | 'paused'
  | 'error';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  mode?: ResponseMode;
  language?: SpeechLanguage;
  detectedLang?: 'hi' | 'en' | 'hinglish';
  latencyMs?: number;
  firstTokenMs?: number;
  isStreaming?: boolean;
  error?: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface HistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export type AccentTheme = 'cosmic' | 'ocean' | 'violet';

export interface SynoPreferences {
  mode: ResponseMode;
  language: SpeechLanguage;
  voiceEngine: VoiceEngine;
  speechRate: number;
  voiceMuted: boolean;
  preferredVoiceURI: string;
  wakeWordEnabled: boolean;
  continuousMode: boolean;
  accentTheme: AccentTheme;
  compactStage: boolean;
}
