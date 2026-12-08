import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Dimensions,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Colors } from '@/constants/colors';

export interface AnalysisStep {
  emoji: string;
  label: string;
}

interface Props {
  uri: string;
  apiDone: boolean;
  onComplete: () => void;
  steps: AnalysisStep[];   // max 5
  headline: string;
}

const { width: SCREEN_W } = Dimensions.get('window');

export function AnalysisLoadingScreen({ uri, apiDone, onComplete, steps, headline }: Props) {
  const { height: SCREEN_H } = useMemo(() => Dimensions.get('window'), []);
  const PHOTO_H = SCREEN_H * 0.45;
  const N = Math.min(steps.length, 5);

  const [rm, setRm]               = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [doneSteps, setDoneSteps]  = useState<Set<number>>(new Set());
  const [isDone, setIsDone]        = useState(false);
  const [dotCount, setDotCount]    = useState(1);

  const stepRef      = useRef(0);
  const normalTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const finishTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Reanimated shared values
  const kbScale  = useSharedValue(1);
  const beamY    = useSharedValue(0);
  const shimmerX = useSharedValue(-SCREEN_W);
  const breathOp = useSharedValue(1);
  const progVal  = useSharedValue(0);
  const ringScale = useSharedValue(1);
  const ringOp   = useSharedValue(0.55);

  // 5 fixed step entrance shared values (always allocated; only N used)
  const op0 = useSharedValue(0); const ty0 = useSharedValue(14);
  const op1 = useSharedValue(0); const ty1 = useSharedValue(14);
  const op2 = useSharedValue(0); const ty2 = useSharedValue(14);
  const op3 = useSharedValue(0); const ty3 = useSharedValue(14);
  const op4 = useSharedValue(0); const ty4 = useSharedValue(14);

  const ss0 = useAnimatedStyle(() => ({ opacity: op0.value, transform: [{ translateY: ty0.value }] }));
  const ss1 = useAnimatedStyle(() => ({ opacity: op1.value, transform: [{ translateY: ty1.value }] }));
  const ss2 = useAnimatedStyle(() => ({ opacity: op2.value, transform: [{ translateY: ty2.value }] }));
  const ss3 = useAnimatedStyle(() => ({ opacity: op3.value, transform: [{ translateY: ty3.value }] }));
  const ss4 = useAnimatedStyle(() => ({ opacity: op4.value, transform: [{ translateY: ty4.value }] }));

  const stepOps    = [op0, op1, op2, op3, op4];
  const stepTys    = [ty0, ty1, ty2, ty3, ty4];
  const stepStyles = [ss0, ss1, ss2, ss3, ss4];

  const photoStyle   = useAnimatedStyle(() => ({ transform: [{ scale: kbScale.value }] }));
  const beamStyle    = useAnimatedStyle(() => ({ transform: [{ translateY: beamY.value }] }));
  const shimmerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shimmerX.value }, { rotate: '18deg' }] }));
  const headStyle    = useAnimatedStyle(() => ({ opacity: breathOp.value }));
  const progStyle    = useAnimatedStyle(() => ({ width: `${progVal.value * 100}%` as any }));
  const ringStyle    = useAnimatedStyle(() => ({ transform: [{ scale: ringScale.value }], opacity: ringOp.value }));

  const showStep = useCallback((idx: number, instant = false) => {
    if (idx >= 5) return;
    if (instant) { stepOps[idx].value = 1; stepTys[idx].value = 0; return; }
    stepOps[idx].value = withTiming(1, { duration: 260 });
    stepTys[idx].value = withTiming(0, { duration: 280, easing: Easing.out(Easing.quad) });
  }, []);

  const advanceStep = useCallback(() => {
    const done = stepRef.current;
    const next = done + 1;
    setDoneSteps(prev => { const s = new Set(prev); s.add(done); return s; });
    stepRef.current = next;
    setCurrentStep(next);
    if (next < N) showStep(next);
    progVal.value = withTiming(Math.min(0.9, (next + 1) / N * 0.9), { duration: 300 });
    Haptics.selectionAsync().catch(() => {});
  }, [showStep, N]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(reducedMotion => {
      setRm(reducedMotion);

      if (reducedMotion) {
        for (let i = 0; i < N; i++) showStep(i, true);
        progVal.value = 0.18;
      } else {
        showStep(0);
        progVal.value = withTiming(0.18, { duration: 300 });

        kbScale.value = withRepeat(
          withTiming(1.08, { duration: 8000, easing: Easing.inOut(Easing.ease) }),
          -1, true
        );
        beamY.value = withRepeat(
          withTiming(PHOTO_H, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
          -1, true
        );
        shimmerX.value = withRepeat(
          withSequence(
            withTiming(SCREEN_W * 1.5, { duration: 1200, easing: Easing.out(Easing.ease) }),
            withDelay(1800, withTiming(-SCREEN_W, { duration: 0 })),
          ),
          -1, false
        );
        breathOp.value = withRepeat(
          withSequence(
            withTiming(0.45, { duration: 1600 }),
            withTiming(1,    { duration: 1600 }),
          ),
          -1, false
        );
        ringScale.value = withRepeat(
          withSequence(withTiming(1.45, { duration: 850 }), withTiming(1, { duration: 850 })),
          -1, false
        );
        ringOp.value = withRepeat(
          withSequence(withTiming(0, { duration: 850 }), withTiming(0.55, { duration: 850 })),
          -1, false
        );
      }

      // Advance steps 0 → (N-2); last step stays active until API responds
      for (let i = 0; i < N - 1; i++) {
        const timer = setTimeout(advanceStep, (i + 1) * (reducedMotion ? 80 : 1800));
        normalTimers.current.push(timer);
      }
    });

    return () => { normalTimers.current.forEach(clearTimeout); };
  }, []);

  useEffect(() => {
    if (rm) return;
    const interval = setInterval(() => setDotCount(c => (c % 3) + 1), 500);
    return () => clearInterval(interval);
  }, [rm]);

  useEffect(() => {
    if (!apiDone) return;

    normalTimers.current.forEach(clearTimeout);
    normalTimers.current = [];

    const stepsLeft = (N - 1) - stepRef.current;
    let delay = 0;
    for (let i = 0; i < stepsLeft; i++) {
      delay += 150;
      finishTimers.current.push(setTimeout(advanceStep, delay));
    }

    delay += 400;
    finishTimers.current.push(setTimeout(() => {
      setIsDone(true);
      progVal.value = withTiming(1, { duration: 350 });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setTimeout(onComplete, 350);
    }, delay));

    return () => { finishTimers.current.forEach(clearTimeout); };
  }, [apiDone]);

  const dots = '.'.repeat(dotCount);

  return (
    <View style={[ss.container, { backgroundColor: Colors.lightMintBg }]}>
      {/* Photo card */}
      <View style={[ss.photoCard, { height: PHOTO_H }]}>
        <Reanimated.View style={[{ flex: 1 }, photoStyle]}>
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        </Reanimated.View>

        {!rm && (
          <Reanimated.View pointerEvents="none" style={[ss.beamWrap, beamStyle]}>
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.72)', 'rgba(200,255,230,0.55)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={ss.beamLine}
            />
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.10)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={ss.beamTrail}
            />
          </Reanimated.View>
        )}

        {!rm && (
          <Reanimated.View pointerEvents="none" style={[ss.shimmerWrap, shimmerStyle]}>
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.20)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={ss.shimmer}
            />
          </Reanimated.View>
        )}
      </View>

      {/* AI steps */}
      <View style={ss.stepsContainer}>
        <Reanimated.Text style={[ss.headline, headStyle]}>{headline}</Reanimated.Text>

        <View style={ss.stepsList}>
          {steps.slice(0, N).map((step, i) => {
            const isActive   = i === currentStep && !isDone;
            const isDoneStep = doneSteps.has(i);
            return (
              <Reanimated.View key={i} style={[ss.stepRow, stepStyles[i]]}>
                <View style={ss.emojiWrap}>
                  {isActive && !rm && (
                    <Reanimated.View style={[ss.pulseRing, ringStyle]} />
                  )}
                  <Text style={ss.stepEmoji}>{step.emoji}</Text>
                </View>
                <Text
                  style={[ss.stepLabel, isActive && ss.stepLabelActive, isDoneStep && ss.stepLabelDone]}
                  numberOfLines={2}
                >
                  {step.label}{isActive && !rm ? dots : ''}
                </Text>
                {isDoneStep && <Text style={ss.checkmark}>✓</Text>}
              </Reanimated.View>
            );
          })}
        </View>

        <View style={ss.progTrack}>
          <Reanimated.View style={[ss.progFill, progStyle]} />
        </View>
      </View>
    </View>
  );
}

const ss = StyleSheet.create({
  container:       { flex: 1, paddingTop: 0 },
  photoCard:       { marginHorizontal: 16, marginTop: 56, borderRadius: 24, overflow: 'hidden' },
  beamWrap:        { position: 'absolute', left: 0, right: 0, top: 0 },
  beamLine:        { height: 3 },
  beamTrail:       { height: 60, marginTop: -3 },
  shimmerWrap:     { position: 'absolute', top: -120, bottom: -120, left: 0, width: 60 },
  shimmer:         { flex: 1 },
  stepsContainer:  { flex: 1, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 24, justifyContent: 'space-between' },
  headline:        { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold', marginBottom: 14, textAlign: 'center', letterSpacing: -0.2 },
  stepsList:       { flex: 1, gap: 10, justifyContent: 'center' },
  stepRow:         { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emojiWrap:       { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  pulseRing:       { position: 'absolute', width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.primaryGreen + '30' },
  stepEmoji:       { fontSize: 22, lineHeight: 28 },
  stepLabel:       { flex: 1, fontSize: 14, color: Colors.textSecondary, fontFamily: 'Inter_400Regular', lineHeight: 20 },
  stepLabelActive: { fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold' },
  stepLabelDone:   { color: Colors.primaryGreen },
  checkmark:       { fontSize: 13, color: Colors.primaryGreen, fontFamily: 'Inter_600SemiBold', marginLeft: 2 },
  progTrack:       { height: 3, backgroundColor: Colors.cardBorder, borderRadius: 2, marginTop: 12, overflow: 'hidden' },
  progFill:        { height: '100%', backgroundColor: Colors.primaryGreen, borderRadius: 2 },
});
