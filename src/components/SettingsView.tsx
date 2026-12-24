import {
  Globe,
  Headphones,
  Info,
  MessageSquarePlus,
  Mic,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AccentTheme,
  ResponseMode,
  SpeechLanguage,
  SynoPreferences,
  VoiceEngine,
} from '../types';
import { isIndianVoice } from '../utils/language';

interface SettingsViewProps {
  prefs: SynoPreferences;
  voices: SpeechSynthesisVoice[];
  isWakeListening: boolean;
  permissionState: 'unknown' | 'granted' | 'denied';
  conversationCount: number;
  onUpdatePrefs: (patch: Partial<SynoPreferences>) => void;
  onNewConversation: () => void;
  onClearAllConversations: () => void;
}

const MODE_OPTIONS: Array<{ value: ResponseMode; label: string; desc: string }> = [
  { value: 'quick', label: 'Quick', desc: 'Short, low-latency answers for fast voice replies' },
  { value: 'normal', label: 'Normal', desc: 'Balanced 3–5 sentence conversational answers' },
  { value: 'detailed', label: 'Detailed', desc: 'Thorough structured explanations and examples' },
];

const LANG_OPTIONS: Array<{ value: SpeechLanguage; label: string; desc: string }> = [
  { value: 'auto', label: 'Auto Detect', desc: 'Matches Hindi, English, or Hinglish automatically' },
  { value: 'hinglish', label: 'Hinglish', desc: 'Conversational Hindi + English mix' },
  { value: 'hindi', label: 'Hindi', desc: 'Devanagari Hindi speech & replies (hi-IN)' },
  { value: 'english', label: 'English', desc: 'Indian English speech & replies (en-IN)' },
];

const THEME_OPTIONS: Array<{
  id: AccentTheme;
  label: string;
  desc: string;
  swatch: string;
}> = [
  {
    id: 'cosmic',
    label: 'Cosmic Indigo',
    desc: 'Deep blue and violet glow',
    swatch: 'from-[#3B82F6] via-[#4F46E5] to-[#7C3AED]',
  },
  {
    id: 'ocean',
    label: 'Ocean Cyan',
    desc: 'Cool cyan and indigo horizon',
    swatch: 'from-[#06B6D4] via-[#2563EB] to-[#6366F1]',
  },
  {
    id: 'violet',
    label: 'Royal Violet',
    desc: 'Rich purple and soft orchid',
    swatch: 'from-[#6366F1] via-[#8B5CF6] to-[#C084FC]',
  },
];

function ToggleSwitch({
  checked,
  label,
  tone = 'accent',
  onChange,
}: {
  checked: boolean;
  label: string;
  tone?: 'accent' | 'danger';
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#818CF8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C1224] ${
        checked
          ? tone === 'danger'
            ? 'bg-rose-500'
            : 'bg-gradient-to-r from-[#3B82F6] to-[#7C3AED]'
          : 'bg-white/15 hover:bg-white/25'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function SectionCard({
  icon: Icon,
  title,
  subtitle,
  children,
}: {
  icon: typeof Mic;
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <section
      className={`w-full rounded-2xl sm:rounded-3xl bg-[#0C1224]/75 backdrop-blur-xl border border-white/[0.09] shadow-[0_12px_40px_rgba(2,6,23,0.42)] p-4 sm:p-6 ${
        children ? 'space-y-4 sm:space-y-5' : ''
      }`}
    >
      <div
        className={`flex items-start gap-3.5 ${
          children ? 'pb-4 border-b border-white/[0.07]' : ''
        }`}
      >
        <span className="flex items-center justify-center w-10 h-10 rounded-2xl bg-gradient-to-br from-[#2563EB]/25 to-[#7C3AED]/25 border border-[#818CF8]/30 text-[#C7D2FE] shrink-0">
          <Icon className="w-[18px] h-[18px]" strokeWidth={1.9} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-base sm:text-[17px] font-semibold text-white tracking-tight">
            {title}
          </h2>
          <p className="text-xs text-[#8A99B3] mt-0.5 leading-relaxed">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

export function SettingsView({
  prefs,
  voices,
  isWakeListening,
  permissionState,
  conversationCount,
  onUpdatePrefs,
  onNewConversation,
  onClearAllConversations,
}: SettingsViewProps) {
  const relevantVoices = Array.from(
    voices
      .filter((v) => /^(hi|en)/i.test(v.lang))
      .reduce((map, voice) => {
        if (!map.has(voice.voiceURI) || (!map.get(voice.voiceURI)!.localService && voice.localService)) {
          map.set(voice.voiceURI, voice);
        }
        return map;
      }, new Map<string, SpeechSynthesisVoice>())
      .values(),
  ).sort((a, b) => {
    const aIndian = isIndianVoice(a) ? 0 : 1;
    const bIndian = isIndianVoice(b) ? 0 : 1;
    if (aIndian !== bIndian) return aIndian - bIndian;
    return a.name.localeCompare(b.name);
  });

  const permissionSummary =
    permissionState === 'granted'
      ? { label: 'Granted', desc: 'Microphone access is active for voice input and wake word.', tone: 'text-emerald-300' }
      : permissionState === 'denied'
        ? { label: 'Blocked', desc: 'Allow microphone permission in browser settings to speak with SYNO AI.', tone: 'text-rose-300' }
        : { label: 'Prompt on use', desc: 'Your browser will ask for microphone access when you tap the orb.', tone: 'text-[#A5B4FC]' };

  return (
    <div className="h-full w-full overflow-y-auto overflow-x-hidden syno-scroll px-2.5 sm:px-7 py-4 sm:py-6 pb-safe">
      <div className="w-full max-w-none lg:max-w-3xl mx-auto space-y-4 sm:space-y-5 pb-8 sm:pb-10">
        {/* Header */}
        <div className="px-1 pb-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white tracking-tight">
            Settings
          </h1>
          <p className="text-sm text-[#8A99B3] mt-1">
            Customize voice playback, response style, language, and appearance. All preferences save locally on this device.
          </p>
        </div>

        {/* 1. General Settings */}
        <SectionCard
          icon={SlidersHorizontal}
          title="General Settings"
          subtitle="Manage session flow and conversation behavior."
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#E2E8F0]">Continuous conversation</div>
                <div className="text-xs text-[#7B8AA5] mt-0.5 leading-relaxed">
                  Automatically start listening again after SYNO AI finishes speaking an answer.
                </div>
              </div>
              <ToggleSwitch
                checked={prefs.continuousMode}
                label="Continuous conversation"
                onChange={() => onUpdatePrefs({ continuousMode: !prefs.continuousMode })}
              />
            </div>

            <div className="pt-4 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-[#E2E8F0]">Fresh conversation</div>
                <div className="text-xs text-[#7B8AA5] mt-0.5">
                  Start a clean thread without losing your saved history ({conversationCount} saved).
                </div>
              </div>
              <button
                type="button"
                onClick={onNewConversation}
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="w-4 h-4 text-[#A5B4FC]" />
                <span>New conversation</span>
              </button>
            </div>
          </div>
        </SectionCard>

        {/* 2. Voice & Speech Settings */}
        <SectionCard
          icon={Volume2}
          title="Voice & Speech Settings"
          subtitle="Configure wake word, voice engine, preferred speaker, and playback speed."
        >
          <div className="space-y-5">
            {/* Hey SYNO Wake Word */}
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#E2E8F0]">
                    <Headphones className="w-4 h-4 text-[#A5B4FC]" />
                    <span>“Hey SYNO” Wake Word</span>
                  </div>
                  <p className="text-xs text-[#7B8AA5] mt-0.5 leading-relaxed">
                    Activates listening when you say “Hey SYNO” while the app is open in the foreground.
                    {isWakeListening ? ' Listening now.' : ''}
                  </p>
                </div>
                <ToggleSwitch
                  checked={prefs.wakeWordEnabled}
                  label="Hey SYNO wake word"
                  onChange={() => onUpdatePrefs({ wakeWordEnabled: !prefs.wakeWordEnabled })}
                />
              </div>

              <div className="rounded-2xl bg-[#090E1D]/90 border border-[#818CF8]/22 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#A5B4D4] leading-relaxed">
                <Info className="w-4 h-4 text-[#818CF8] shrink-0 mt-0.5" />
                <p>
                  Foreground only: Browsers and mobile operating systems restrict always-on background microphone access. Wake word pauses automatically when minimized; tap the orb anytime as fallback.
                </p>
              </div>
            </div>

            {/* Voice Engine */}
            <div className="space-y-2.5 pt-4 border-t border-white/[0.06]">
              <label htmlFor="voice-engine-select" className="block text-sm font-medium text-[#E2E8F0]">
                Voice Engine
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {([
                  {
                    id: 'instant' as VoiceEngine,
                    label: 'Instant device voice',
                    sub: 'Lowest delay with sentence-by-sentence speech',
                  },
                  {
                    id: 'studio' as VoiceEngine,
                    label: 'Natural AI voice',
                    sub: 'Studio-quality Gemini TTS with automatic fallback',
                  },
                ]).map((engine) => {
                  const active = prefs.voiceEngine === engine.id;
                  return (
                    <button
                      key={engine.id}
                      type="button"
                      onClick={() => onUpdatePrefs({ voiceEngine: engine.id })}
                      className={`p-3.5 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                        active
                          ? 'bg-gradient-to-br from-[#1B254A] to-[#271C4A] border-[#818CF8]/55 text-white shadow-[0_6px_20px_rgba(79,70,229,0.18)]'
                          : 'bg-[#090E1D]/80 border-white/[0.08] text-[#94A3B8] hover:border-white/[0.16] hover:text-white'
                      }`}
                    >
                      <div className="text-sm font-medium">{engine.label}</div>
                      <div className="text-xs text-[#7B8AA5] mt-1 leading-relaxed">{engine.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Preferred Voice Dropdown */}
            {prefs.voiceEngine === 'instant' && relevantVoices.length > 0 && (
              <div className="space-y-2">
                <label htmlFor="voice-select" className="block text-sm font-medium text-[#E2E8F0]">
                  Preferred Hindi / English Voice
                </label>
                <select
                  id="voice-select"
                  value={prefs.preferredVoiceURI}
                  onChange={(e) => onUpdatePrefs({ preferredVoiceURI: e.target.value })}
                  className="w-full max-w-full min-w-0 h-11 px-3 sm:px-3.5 rounded-xl bg-[#090E1D] border border-white/[0.12] text-base sm:text-sm text-white focus:outline-none focus:border-[#818CF8] cursor-pointer"
                >
                  <option value="">Automatic (match reply language)</option>
                  {relevantVoices.map((voice, index) => (
                    <option key={`${voice.voiceURI}-${voice.lang}-${index}`} value={voice.voiceURI}>
                      {voice.name} ({voice.lang})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Speaking Speed Slider */}
            <div className="space-y-2.5 pt-4 border-t border-white/[0.06]">
              <div className="flex items-center justify-between text-sm">
                <label htmlFor="speech-rate-slider" className="font-medium text-[#E2E8F0]">
                  Speaking Speed
                </label>
                <span className="font-mono tabular-nums text-xs px-2.5 py-1 rounded-lg bg-[#161F3E] border border-[#818CF8]/30 text-[#C7D2FE]">
                  {prefs.speechRate.toFixed(2)}x
                </span>
              </div>
              <input
                id="speech-rate-slider"
                type="range"
                min={0.75}
                max={1.4}
                step={0.05}
                value={prefs.speechRate}
                onChange={(e) => onUpdatePrefs({ speechRate: Number(e.target.value) })}
                className="w-full h-2 rounded-full accent-[#7C3AED] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#64748B] font-mono">
                <span>0.75x Slower</span>
                <span>1.00x Normal</span>
                <span>1.40x Faster</span>
              </div>
            </div>

            {/* Mute Voice Output */}
            <div className="flex items-center justify-between gap-4 pt-4 border-t border-white/[0.06]">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#E2E8F0]">Mute voice output</div>
                <div className="text-xs text-[#7B8AA5] mt-0.5">
                  Display replies as text silently without speaking aloud.
                </div>
              </div>
              <ToggleSwitch
                checked={prefs.voiceMuted}
                label="Mute voice output"
                tone="danger"
                onChange={() => onUpdatePrefs({ voiceMuted: !prefs.voiceMuted })}
              />
            </div>
          </div>
        </SectionCard>

        {/* 3. AI Response Settings */}
        <SectionCard
          icon={Sparkles}
          title="AI Response Settings"
          subtitle="Choose how concise or detailed SYNO AI answers should be by default."
        >
          <div className="space-y-4">
            <div>
              <label htmlFor="response-mode-select" className="block text-sm font-medium text-[#E2E8F0] mb-2">
                Default Response Mode
              </label>
              <select
                id="response-mode-select"
                value={prefs.mode}
                onChange={(e) => onUpdatePrefs({ mode: e.target.value as ResponseMode })}
                className="w-full max-w-full min-w-0 h-11 px-3 sm:px-3.5 rounded-xl bg-[#090E1D] border border-white/[0.12] text-base sm:text-sm text-white focus:outline-none focus:border-[#818CF8] cursor-pointer"
              >
                {MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.desc}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {MODE_OPTIONS.map((opt) => {
                const active = prefs.mode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdatePrefs({ mode: opt.value })}
                    className={`p-3.5 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-gradient-to-br from-[#1B254A] to-[#271C4A] border-[#818CF8]/55 text-white'
                        : 'bg-[#090E1D]/80 border-white/[0.08] text-[#94A3B8] hover:border-white/[0.16] hover:text-white'
                    }`}
                  >
                    <div className="text-sm font-semibold">{opt.label}</div>
                    <div className="text-[11px] text-[#7B8AA5] mt-1 leading-relaxed">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </SectionCard>

        {/* 4. Language Settings */}
        <SectionCard
          icon={Globe}
          title="Language Settings"
          subtitle="Select your preferred speech recognition and reply language."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {LANG_OPTIONS.map((opt) => {
              const active = prefs.language === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdatePrefs({ language: opt.value })}
                  className={`p-3.5 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                    active
                      ? 'bg-gradient-to-br from-[#1B254A] to-[#271C4A] border-[#818CF8]/55 text-white'
                      : 'bg-[#090E1D]/80 border-white/[0.08] text-[#94A3B8] hover:border-white/[0.16] hover:text-white'
                  }`}
                >
                  <div className="text-sm font-medium">{opt.label}</div>
                  <div className="text-xs text-[#7B8AA5] mt-0.5 leading-relaxed">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </SectionCard>

        {/* 5. Appearance Settings */}
        <SectionCard
          icon={Palette}
          title="Appearance Settings"
          subtitle="Personalize the ambient gradient accent and Voice stage proportions."
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEME_OPTIONS.map((theme) => {
                const active = prefs.accentTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ accentTheme: theme.id })}
                    className={`p-3.5 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-gradient-to-br from-[#1B254A] to-[#271C4A] border-[#818CF8]/55 text-white'
                        : 'bg-[#090E1D]/80 border-white/[0.08] text-[#94A3B8] hover:border-white/[0.16] hover:text-white'
                    }`}
                  >
                    <div className={`h-3 w-full rounded-full bg-gradient-to-r ${theme.swatch} mb-3`} />
                    <div className="text-sm font-medium">{theme.label}</div>
                    <div className="text-[11px] text-[#7B8AA5] mt-0.5">{theme.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4 pt-4 border-t border-white/[0.06]">
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#E2E8F0]">Compact voice orb</div>
                <div className="text-xs text-[#7B8AA5] mt-0.5">
                  Uses a slightly smaller microphone orb to leave more room for long answers.
                </div>
              </div>
              <ToggleSwitch
                checked={prefs.compactStage}
                label="Compact voice orb"
                onChange={() => onUpdatePrefs({ compactStage: !prefs.compactStage })}
              />
            </div>
          </div>
        </SectionCard>

        {/* 6. Privacy & Permissions */}
        <SectionCard
          icon={ShieldCheck}
          title="Privacy & Permissions"
          subtitle="Microphone status and local-only storage controls."
        >
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#090E1D]/85 border border-white/[0.08] p-3.5 sm:p-4 flex flex-col min-[390px]:flex-row min-[390px]:items-start justify-between gap-2.5 sm:gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <Mic className="w-4 h-4 text-[#A5B4FC] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#E2E8F0]">Microphone access</div>
                  <p className="text-xs text-[#7B8AA5] mt-0.5 leading-relaxed">
                    {permissionSummary.desc}
                  </p>
                </div>
              </div>
              <span className={`text-xs font-semibold shrink-0 whitespace-nowrap pl-7 min-[390px]:pl-0 ${permissionSummary.tone}`}>
                {permissionSummary.label}
              </span>
            </div>

            <p className="text-xs text-[#8A99B3] leading-relaxed">
              Your conversations and preferences are stored exclusively in this browser’s local storage. No login, no user account, and no cloud database are used.
            </p>

            <button
              type="button"
              onClick={onClearAllConversations}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/35 text-sm font-medium text-rose-200 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear all local conversations</span>
            </button>
          </div>
        </SectionCard>

        {/* 7. About SYNO AI */}
        <SectionCard
          icon={Info}
          title="About SYNO AI"
          subtitle="SYNO AI — Fast multilingual voice assistant built for natural Hindi, English, and Hinglish conversations."
        />
      </div>
    </div>
  );
}
