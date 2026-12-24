import { useEffect, useRef, useState } from 'react';
import type { AssistantPhase } from '../types';

interface VoiceWaveformProps {
  phase: AssistantPhase;
  audioLevel: number;
  voiceMuted: boolean;
}

const BAR_COUNT = 29;
const CENTER = Math.floor(BAR_COUNT / 2);

export function VoiceWaveform({ phase, audioLevel, voiceMuted }: VoiceWaveformProps) {
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.14));
  const audioLevelRef = useRef(audioLevel);
  audioLevelRef.current = audioLevel;

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setLevels(
        Array.from({ length: BAR_COUNT }, (_, i) => {
          const dist = Math.abs(i - CENTER) / CENTER;
          if (phase === 'listening' || phase === 'recording' || phase === 'speaking') {
            return 0.35 + (1 - dist) * 0.45;
          }
          if (phase === 'thinking' || phase === 'transcribing' || phase === 'wake-listening') {
            return 0.22 + (1 - dist) * 0.2;
          }
          return 0.14;
        }),
      );
      return;
    }

    let rafId = 0;
    const animate = (now: number) => {
      const t = now / 1000;
      const mic = audioLevelRef.current;

      const next = Array.from({ length: BAR_COUNT }, (_, i) => {
        const dist = Math.abs(i - CENTER) / CENTER;
        const envelope = Math.max(0.16, Math.cos(dist * Math.PI * 0.48));

        if (phase === 'error') return 0.09 + 0.03 * envelope;
        if (phase === 'paused') return 0.14 + 0.08 * envelope;
        if (phase === 'wake-listening') {
          const gentle = 0.5 + 0.5 * Math.sin(t * 2.6 - dist * 3.1);
          return 0.11 + gentle * 0.18 * envelope;
        }
        if (phase === 'listening' || phase === 'recording') {
          const dynamic = Math.max(phase === 'recording' ? 0.32 : 0.18, mic * 1.22);
          const wave =
            0.55 +
            0.45 * Math.sin(t * 7.8 + i * 0.62) * Math.cos(t * 3.1 - i * 0.25);
          return Math.min(1, Math.max(0.12, dynamic * wave * envelope + 0.09 * envelope));
        }
        if (phase === 'thinking' || phase === 'transcribing') {
          const sweep = 0.5 + 0.5 * Math.sin(t * 4.5 - dist * 4.8);
          return 0.14 + sweep * 0.44 * envelope;
        }
        if (phase === 'speaking') {
          if (voiceMuted) return 0.11 + 0.05 * envelope;
          const cadence =
            0.5 +
            0.3 * Math.sin(t * 8.4 + i * 0.52) +
            0.2 * Math.sin(t * 13.1 - i * 0.85);
          return Math.min(0.98, Math.max(0.14, (0.28 + cadence * 0.62) * envelope));
        }
        const breathe = 0.5 + 0.5 * Math.sin(t * 1.65 - dist * 2.2);
        return 0.09 + breathe * 0.09 * envelope;
      });

      setLevels(next);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [phase, voiceMuted]);

  const barColor =
    phase === 'error'
      ? 'bg-rose-400/80'
      : phase === 'thinking' || phase === 'transcribing'
        ? 'bg-gradient-to-t from-[#6366F1] to-[#C4B5FD]'
        : phase === 'speaking'
          ? voiceMuted
            ? 'bg-slate-500/40'
            : 'bg-gradient-to-t from-[#38BDF8] via-[#818CF8] to-[#C084FC]'
          : phase === 'recording'
            ? 'bg-gradient-to-t from-[#2563EB] via-[#38BDF8] to-[#C084FC]'
            : phase === 'listening'
              ? 'bg-gradient-to-t from-[#3B82F6] via-[#60A5FA] to-[#A78BFA]'
              : phase === 'wake-listening'
                ? 'bg-gradient-to-t from-[#4F46E5]/70 to-[#818CF8]/75'
                : 'bg-indigo-400/30';

  return (
    <div
      className="flex items-center justify-center gap-[3px] sm:gap-[4px] h-9 sm:h-11 lg:h-12 w-full max-w-[260px] sm:max-w-[320px] lg:max-w-[360px] mx-auto select-none overflow-hidden shrink-0"
      aria-hidden="true"
    >
      {levels.map((level, index) => (
        <span
          key={index}
          className={`w-[3px] h-8 sm:h-10 lg:h-11 rounded-full shrink-0 will-change-transform ${barColor}`}
          style={{
            transform: `scaleY(${level.toFixed(3)})`,
            opacity: Math.min(1, 0.35 + level * 0.72),
          }}
        />
      ))}
    </div>
  );
}
