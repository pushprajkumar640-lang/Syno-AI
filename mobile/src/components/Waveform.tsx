import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import type { AssistantPhase } from '../types';

interface WaveformProps {
  phase: AssistantPhase;
  volume: number;
  voiceMuted: boolean;
}

const BAR_COUNT = 19;

export function Waveform({ phase, volume, voiceMuted }: WaveformProps) {
  const anims = useRef(
    Array.from({ length: BAR_COUNT }, () => new Animated.Value(0.18)),
  ).current;

  useEffect(() => {
    const loops = anims.map((val, idx) => {
      const centerDist = Math.abs(idx - Math.floor(BAR_COUNT / 2)) / (BAR_COUNT / 2);
      const envelope = Math.max(0.25, 1 - centerDist * 0.72);

      let target = 0.16 * envelope;
      if (phase === 'listening') {
        target = Math.min(1, (0.35 + volume * 0.08) * envelope);
      } else if (phase === 'speaking' && !voiceMuted) {
        target = (0.38 + ((idx % 3) * 0.22)) * envelope;
      } else if (phase === 'thinking') {
        target = 0.45 * envelope;
      } else if (phase === 'wake-listening') {
        target = 0.28 * envelope;
      }

      return Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: target,
            duration: 240 + (idx % 5) * 75,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: Math.max(0.12, target * 0.35),
            duration: 240 + (idx % 4) * 85,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
    });

    loops.forEach((loop) => loop.start());
    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [anims, phase, voiceMuted, volume]);

  const barColor =
    phase === 'error'
      ? '#FB7185'
      : phase === 'thinking'
        ? '#C4B5FD'
        : phase === 'speaking'
          ? voiceMuted
            ? '#475569'
            : '#818CF8'
          : phase === 'listening'
            ? '#60A5FA'
            : phase === 'wake-listening'
              ? 'rgba(129, 140, 248, 0.7)'
              : 'rgba(129, 140, 248, 0.32)';

  return (
    <View style={styles.row} accessible={false}>
      {anims.map((scaleY, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.bar,
            {
              backgroundColor: barColor,
              transform: [{ scaleY }],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    gap: 5,
  },
  bar: {
    width: 3,
    height: 42,
    borderRadius: 2,
  },
});
