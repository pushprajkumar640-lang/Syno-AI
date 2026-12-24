export type ResponseMode = 'quick' | 'normal' | 'detailed';
export type SpeechLanguage = 'auto' | 'hinglish' | 'hindi' | 'english';
export type AppTab = 'voice' | 'chat' | 'settings';

export type AssistantPhase =
  | 'idle'
  | 'wake-listening'
  | 'listening'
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

export interface SynoPreferences {
  mode: ResponseMode;
  language: SpeechLanguage;
  speechRate: number;
  voiceMuted: boolean;
  preferredVoiceIdentifier: string;
  wakeWordEnabled: boolean;
  continuousMode: boolean;
}
