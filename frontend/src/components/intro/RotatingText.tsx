import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";

import { COLORS } from "../../theme/colors";

interface RotatingTextProps {
  prefix: string;
  words: readonly string[];
  totalDurationMs?: number;
  staggerMs?: number;
  highlightColor?: string;
  onComplete?: () => void;
}

export function RotatingText({
  prefix,
  words,
  totalDurationMs = 2400,
  staggerMs = 16,
  highlightColor = COLORS.primary,
  onComplete,
}: RotatingTextProps): React.JSX.Element {
  const [wordIndex, setWordIndex] = useState(0);
  const currentWord = words[wordIndex] ?? words[0] ?? "";
  const chars = useMemo(() => Array.from(currentWord), [currentWord]);

  const perWordMs = Math.max(550, Math.floor(totalDurationMs / Math.max(1, words.length)));

  const animValues = useRef<Animated.Value[]>([]);
  if (animValues.current.length !== chars.length) {
    animValues.current = chars.map(() => new Animated.Value(0));
  }

  useEffect(() => {
    const values = animValues.current;
    values.forEach((v) => v.setValue(0));

    const enterAnims = values.map((val) =>
      Animated.spring(val, {
        toValue: 1,
        friction: 9,
        tension: 180,
        useNativeDriver: true,
      }),
    );

    const exitAnims = values.map((val) =>
      Animated.timing(val, {
        toValue: 2,
        duration: 140,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    );

    const enterGroup = Animated.stagger(staggerMs, enterAnims);
    enterGroup.start();

    const isLastWord = wordIndex >= words.length - 1;
    const holdTime = Math.max(260, perWordMs - 170);

    const exitTimer = setTimeout(() => {
      if (isLastWord) {
        onComplete?.();
        return;
      }
      Animated.stagger(staggerMs, exitAnims).start(({ finished }) => {
        if (finished) {
          setWordIndex((prev) => prev + 1);
        }
      });
    }, holdTime);

    return () => {
      clearTimeout(exitTimer);
      enterGroup.stop();
    };
  }, [onComplete, perWordMs, staggerMs, wordIndex, words.length]);

  const isAttachedTitle = wordIndex === 0;

  return (
    <View style={[styles.row, isAttachedTitle ? styles.rowAttached : styles.rowSplit]}>
      <Text style={styles.prefixText}>{prefix}</Text>
      <View
        style={[
          styles.pill,
          isAttachedTitle && styles.pillAttached,
          { backgroundColor: highlightColor },
        ]}
      >
        <View style={styles.wordRow}>
          {chars.map((char, idx) => {
            const anim = animValues.current[idx] ?? new Animated.Value(1);
            const translateY = anim.interpolate({
              inputRange: [0, 1, 2],
              outputRange: [24, 0, -24],
            });
            const opacity = anim.interpolate({
              inputRange: [0, 0.4, 1, 1.6, 2],
              outputRange: [0, 1, 1, 0.5, 0],
            });
            return (
              <Animated.Text
                key={`${wordIndex}-${idx}-${char}`}
                style={[
                  styles.wordChar,
                  {
                    opacity,
                    transform: [{ translateY }],
                  },
                ]}
              >
                {char}
              </Animated.Text>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  rowAttached: {
    gap: 1,
  },
  rowSplit: {
    gap: 9,
  },
  prefixText: {
    color: COLORS.white,
    fontSize: 36,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    overflow: "hidden",
    alignSelf: "center",
  },
  pillAttached: {
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  wordRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  wordChar: {
    color: COLORS.white,
    fontSize: 34,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
});
