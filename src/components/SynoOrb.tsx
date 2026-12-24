import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { AccentTheme, AssistantPhase } from '../types';

interface SynoOrbProps {
  phase: AssistantPhase;
  audioLevel: number;
  accentTheme?: AccentTheme;
  compact?: boolean;
  onClick: () => void;
}

const THEME_PALETTES: Record<
  AccentTheme,
  {
    idle: string;
    thinking: string;
    speaking: string;
    listening: string;
    wake: string;
    aura: string;
    shadow: string;
    ringPrimary: string;
    ringSecondary: string;
    spinTop: string;
    spinRight: string;
  }
> = {
  cosmic: {
    idle: 'from-[#2563EB] via-[#4F46E5] to-[#6D28D9]',
    thinking: 'from-[#4F46E5] via-[#7C3AED] to-[#2563EB]',
    speaking: 'from-[#38BDF8] via-[#6366F1] to-[#9333EA]',
    listening: 'from-[#60A5FA] via-[#4F46E5] to-[#7E22CE]',
    wake: 'from-[#312E81] via-[#3B82F6] to-[#6D28D9]',
    aura: 'from-[#3B82F6]/35 via-[#7C3AED]/30 to-[#38BDF8]/25',
    shadow: 'shadow-[0_0_70px_rgba(99,102,241,0.42)]',
    ringPrimary: 'border-[#818CF8]/50',
    ringSecondary: 'border-[#60A5FA]/35',
    spinTop: 'border-t-[#A78BFA]',
    spinRight: 'border-r-[#60A5FA]/60',
  },
  ocean: {
    idle: 'from-[#0284C7] via-[#2563EB] to-[#4F46E5]',
    thinking: 'from-[#06B6D4] via-[#2563EB] to-[#6366F1]',
    speaking: 'from-[#22D3EE] via-[#3B82F6] to-[#6366F1]',
    listening: 'from-[#38BDF8] via-[#0EA5E9] to-[#4F46E5]',
    wake: 'from-[#0C4A6E] via-[#0284C7] to-[#4338CA]',
    aura: 'from-[#06B6D4]/32 via-[#3B82F6]/30 to-[#6366F1]/24',
    shadow: 'shadow-[0_0_70px_rgba(14,165,233,0.42)]',
    ringPrimary: 'border-[#38BDF8]/50',
    ringSecondary: 'border-[#818CF8]/35',
    spinTop: 'border-t-[#22D3EE]',
    spinRight: 'border-r-[#818CF8]/60',
  },
  violet: {
    idle: 'from-[#4F46E5] via-[#7C3AED] to-[#A855F7]',
    thinking: 'from-[#6366F1] via-[#9333EA] to-[#C084FC]',
    speaking: 'from-[#818CF8] via-[#A855F7] to-[#EC4899]',
    listening: 'from-[#60A5FA] via-[#8B5CF6] to-[#C084FC]',
    wake: 'from-[#312E81] via-[#6D28D9] to-[#9333EA]',
    aura: 'from-[#6366F1]/34 via-[#9333EA]/32 to-[#C084FC]/24',
    shadow: 'shadow-[0_0_70px_rgba(147,51,234,0.44)]',
    ringPrimary: 'border-[#C084FC]/50',
    ringSecondary: 'border-[#818CF8]/35',
    spinTop: 'border-t-[#D8B4FE]',
    spinRight: 'border-r-[#818CF8]/60',
  },
};

export function SynoOrb({
  phase,
  audioLevel,
  accentTheme = 'cosmic',
  compact = false,
  onClick,
}: SynoOrbProps) {
  const isListening = phase === 'listening' || phase === 'recording';
  const isRecording = phase === 'recording';
  const isWake = phase === 'wake-listening';
  const isThinking = phase === 'thinking' || phase === 'transcribing';
  const isSpeaking = phase === 'speaking';
  const isPaused = phase === 'paused';
  const palette = THEME_PALETTES[accentTheme];

  const orbScale = isListening ? 1 + audioLevel * (isRecording ? 0.28 : 0.2) : isSpeaking ? 1.08 : 1;
  const haloScale = isListening ? 1.15 + audioLevel * (isRecording ? 0.55 : 0.4) : isSpeaking ? 1.24 : isWake ? 1.06 : 1;

  const ariaLabel = isRecording
    ? 'Recording — tap to stop voice mode'
    : isListening
      ? 'Listening — tap to stop voice mode'
      : phase === 'transcribing'
        ? 'Transcribing speech — tap to stop'
        : isThinking
          ? 'Thinking — tap to stop'
          : isSpeaking
            ? 'Speaking — tap to interrupt and speak'
            : isPaused
              ? 'Paused — tap to speak'
              : isWake
                ? 'Hey SYNO active — tap to speak to SYNO AI now'
                : 'Tap to start SYNO AI voice conversation';

  const orbGradient = isThinking
    ? palette.thinking
    : isSpeaking
      ? palette.speaking
      : isListening
        ? palette.listening
        : isWake
          ? palette.wake
          : phase === 'error'
            ? 'from-[#9F1239] via-[#6D28D9] to-[#1E1B4B]'
            : palette.idle;

  return (
    <div
      className={`relative flex items-center justify-center select-none shrink-0 ${
        compact
          ? 'w-36 h-36 sm:w-44 sm:h-44 lg:w-52 lg:h-52'
          : 'w-44 h-44 sm:w-52 sm:h-52 lg:w-64 lg:h-64'
      }`}
    >
      {/* Outer deep blue-purple ambient aura */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 rounded-full bg-gradient-to-tr ${palette.aura} blur-3xl transition-transform duration-150 will-change-transform pointer-events-none ${
          isListening || isSpeaking ? 'opacity-100' : isWake ? 'opacity-80 animate-syno-breathe' : 'opacity-65 animate-syno-breathe'
        }`}
        style={{ transform: `scale(${haloScale.toFixed(3)})` }}
      />

      {/* Expanding acoustic pulse rings when listening / speaking / wake standby */}
      {(isListening || isSpeaking) && (
        <>
          <span
            aria-hidden="true"
            className={`absolute rounded-full border ${palette.ringPrimary} animate-syno-ring pointer-events-none ${
              compact
                ? 'w-24 h-24 sm:w-28 sm:h-28 lg:w-32 lg:h-32'
                : 'w-28 h-28 sm:w-32 sm:h-32 lg:w-40 lg:h-40'
            }`}
          />
          <span
            aria-hidden="true"
            className={`absolute rounded-full border ${palette.ringSecondary} animate-syno-ring-delayed pointer-events-none ${
              compact
                ? 'w-24 h-24 sm:w-28 sm:h-28 lg:w-32 lg:h-32'
                : 'w-28 h-28 sm:w-32 sm:h-32 lg:w-40 lg:h-40'
            }`}
          />
        </>
      )}

      {isWake && (
        <span
          aria-hidden="true"
          className={`absolute rounded-full border ${palette.ringPrimary} opacity-50 animate-syno-breathe pointer-events-none ${
            compact
              ? 'w-28 h-28 sm:w-32 sm:h-32 lg:w-36 lg:h-36'
              : 'w-32 h-32 sm:w-36 sm:h-36 lg:w-44 lg:h-44'
          }`}
        />
      )}

      {/* Orbiting arc while processing */}
      {isThinking && (
        <span
          aria-hidden="true"
          className={`absolute rounded-full border-2 border-transparent ${palette.spinTop} ${palette.spinRight} animate-syno-spin pointer-events-none ${
            compact
              ? 'w-[116px] h-[116px] sm:w-[132px] sm:h-[132px] lg:w-[148px] lg:h-[148px]'
              : 'w-[132px] h-[132px] sm:w-[152px] sm:h-[152px] lg:w-[184px] lg:h-[184px]'
          }`}
        />
      )}

      {/* Main glowing AI Orb + Microphone Trigger */}
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`relative z-10 flex items-center justify-center rounded-full bg-gradient-to-br ${orbGradient} p-[2px] ${palette.shadow} transition-transform duration-150 will-change-transform cursor-pointer active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-4 focus-visible:ring-offset-[#060913] ${
          compact
            ? 'w-24 h-24 sm:w-28 sm:h-28 lg:w-32 lg:h-32'
            : 'w-28 h-28 sm:w-32 sm:h-32 lg:w-40 lg:h-40'
        }`}
        style={{ transform: `scale(${orbScale.toFixed(3)})` }}
      >
        <span className="flex items-center justify-center w-full h-full rounded-full bg-[#090E1D]/65 backdrop-blur-md">
          {isThinking ? (
            <Loader2
              className={`${compact ? 'w-8 h-8 lg:w-9 lg:h-9' : 'w-9 h-9 sm:w-10 sm:h-10 lg:w-12 lg:h-12'} text-[#C4B5FD] animate-spin`}
              strokeWidth={1.8}
            />
          ) : isSpeaking ? (
            <Volume2
              className={`${compact ? 'w-8 h-8 lg:w-9 lg:h-9' : 'w-9 h-9 sm:w-10 sm:h-10 lg:w-12 lg:h-12'} text-[#E0E7FF]`}
              strokeWidth={1.8}
            />
          ) : (
            <Mic
              className={`${compact ? 'w-8 h-8 lg:w-9 lg:h-9' : 'w-9 h-9 sm:w-10 sm:h-10 lg:w-12 lg:h-12'} text-white`}
              strokeWidth={1.9}
            />
          )}
        </span>

        {isThinking && (
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 right-2.5 lg:bottom-3.5 lg:right-3.5 flex items-center justify-center w-6 h-6 rounded-full bg-[#0B1020]/90 border border-[#A78BFA]/50"
          >
            <Square className="w-2.5 h-2.5 fill-[#C4B5FD] text-[#C4B5FD]" />
          </span>
        )}
      </button>
    </div>
  );
}
