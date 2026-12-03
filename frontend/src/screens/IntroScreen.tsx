import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useCallback, useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { RotatingText } from "../components/intro/RotatingText";
import type { RootStackParamList } from "../navigation/types";
import { warmupLocalDb } from "../services/localDb";
import { warmupSecureStorage } from "../services/secureStorage";
import { COLORS } from "../theme/colors";

type Props = NativeStackScreenProps<RootStackParamList, "Intro">;

const ROTATING_WORDS = ["48", "events!", "tasks!", "bills!"] as const;

export function IntroScreen({ navigation }: Props): React.JSX.Element {
  const screenFade = useRef(new Animated.Value(1)).current;
  const exitingRef = useRef(false);

  useEffect(() => {
    void Promise.all([warmupLocalDb(), warmupSecureStorage()]).catch(() => undefined);
  }, []);

  const transitionToHome = useCallback(() => {
    if (exitingRef.current) {
      return;
    }
    exitingRef.current = true;
    Animated.timing(screenFade, {
      toValue: 0,
      duration: 280,
      useNativeDriver: true,
    }).start(() => {
      navigation.replace("Home");
    });
  }, [navigation, screenFade]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <Animated.View style={[styles.container, { opacity: screenFade }]}>
        <Pressable style={styles.textStage} onPress={transitionToHome}>
          <RotatingText
            prefix="Before"
            words={ROTATING_WORDS}
            totalDurationMs={2800}
            staggerMs={16}
            highlightColor={COLORS.primary}
            onComplete={transitionToHome}
          />
        </Pressable>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  textStage: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
});
