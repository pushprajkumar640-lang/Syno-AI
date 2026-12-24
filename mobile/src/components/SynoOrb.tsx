import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import type { AssistantPhase } from '../types';

interface SynoOrbProps {
  phase: AssistantPhase;
  volume: number;
  onPress: () => void;
}

export function SynoOrb({ phase, volume, onPress }: SynoOrbProps) {
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const ringAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const breathing = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: phase === 'thinking' ? 700 : 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: phase === 'thinking' ? 700 : 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    breathing.start();
    return () => breathing.stop();
  }, [phase, pulseAnim]);

  useEffect(() => {
    if (phase === 'listening' || phase === 'speaking') {
      const ripple = Animated.loop(
        Animated.timing(ringAnim, {
          toValue: 1,
          duration: 1700,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      );
      ripple.start();
      return () => ripple.stop();
    }
    ringAnim.setValue(0);
    return undefined;
  }, [phase, ringAnim]);

  const dynamicBoost = phase === 'listening' ? Math.min(0.18, volume * 0.025) : 0;
  const orbScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, phase === 'speaking' ? 1.09 : 1.045 + dynamicBoost],
  });

  const ringScale = ringAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.55],
  });
  const ringOpacity = ringAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.5, 0],
  });

  const gradientColors: [string, string, string] =
    phase === 'thinking'
      ? ['#4F46E5', '#7C3AED', '#2563EB']
      : phase === 'speaking'
        ? ['#38BDF8', '#6366F1', '#9333EA']
        : phase === 'listening'
          ? ['#60A5FA', '#4F46E5', '#7E22CE']
          : phase === 'error'
            ? ['#9F1239', '#6D28D9', '#1E1B4B']
            : ['#2563EB', '#4F46E5', '#6D28D9'];

  const iconName =
    phase === 'speaking'
      ? 'volume-high'
      : phase === 'thinking'
        ? 'stop'
        : 'mic';

  return (
    <View style={styles.container}>
      {(phase === 'listening' || phase === 'speaking') && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.ring,
            {
              transform: [{ scale: ringScale }],
              opacity: ringOpacity,
            },
          ]}
        />
      )}

      <Animated.View style={[styles.orbOuter, { transform: [{ scale: orbScale }] }]}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={
            phase === 'listening'
              ? 'Listening, tap to send'
              : phase === 'thinking'
                ? 'Thinking, tap to stop'
                : phase === 'speaking'
                  ? 'Speaking, tap to interrupt'
                  : 'Tap to speak to SYNO AI'
          }
          style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
        >
          <LinearGradient
            colors={gradientColors}
            start={{ x: 0.1, y: 0.1 }}
            end={{ x: 0.9, y: 0.9 }}
            style={styles.gradientBorder}
          >
            <View style={styles.innerCore}>
              <Ionicons name={iconName} size={42} color="#FFFFFF" />
            </View>
          </LinearGradient>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 196,
    height: 196,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 1.5,
    borderColor: '#818CF8',
  },
  orbOuter: {
    width: 136,
    height: 136,
    borderRadius: 68,
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 28,
    elevation: 18,
  },
  pressable: {
    width: 136,
    height: 136,
    borderRadius: 68,
  },
  pressed: {
    transform: [{ scale: 0.94 }],
  },
  gradientBorder: {
    flex: 1,
    borderRadius: 68,
    padding: 2,
  },
  innerCore: {
    flex: 1,
    borderRadius: 66,
    backgroundColor: 'rgba(9, 14, 29, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
