import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  Dimensions,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Stethoscope } from 'lucide-react-native';

import { Colors } from '@/constants/colors';
import { usePlantDiagnosis } from '@/hooks/usePlantDiagnosis';
import { useLocale } from '@/hooks/useLocale';
import { pendingImageStore } from '@/stores/pendingImageStore';
import { diagnosisStore } from '@/stores/diagnosisStore';

const { width: SCREEN_W } = Dimensions.get('window');
const FRAME_SIZE = SCREEN_W * 0.72;
const MAX_API_EDGE = 1024;

async function resizeForAPI(uri: string, srcW: number, srcH: number): Promise<string> {
  const longest = Math.max(srcW, srcH);
  const result = await ImageManipulator.manipulateAsync(
    uri,
    longest > MAX_API_EDGE
      ? [srcW >= srcH ? { resize: { width: MAX_API_EDGE } } : { resize: { height: MAX_API_EDGE } }]
      : [],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
  );
  return result.base64 ?? '';
}

// ── Scanning line animation ───────────────────────────────────────────────────
function ScanLine() {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(progress, { toValue: 1, duration: 2400, useNativeDriver: true })
    );
    anim.start();
    return () => anim.stop();
  }, []);

  const translateY = progress.interpolate({
    inputRange: [0, 0.9, 1],
    outputRange: [0, FRAME_SIZE - 2, FRAME_SIZE - 2],
  });
  const opacity = progress.interpolate({
    inputRange: [0, 0.06, 0.86, 0.94, 1],
    outputRange: [0, 0.9, 0.9, 0, 0],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity, transform: [{ translateY }] }}
    >
      <LinearGradient
        colors={['transparent', 'rgba(82,183,136,0.9)', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ height: 1.5 }}
      />
      <LinearGradient
        colors={['transparent', 'rgba(82,183,136,0.18)', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ height: 10, marginTop: -4 }}
      />
    </Animated.View>
  );
}

// ── Corner brackets ───────────────────────────────────────────────────────────
const CORNER_DEFS = [
  { top: 0, left: 0, borderTopWidth: 2.5, borderLeftWidth: 2.5 },
  { top: 0, right: 0, borderTopWidth: 2.5, borderRightWidth: 2.5 },
  { bottom: 0, left: 0, borderBottomWidth: 2.5, borderLeftWidth: 2.5 },
  { bottom: 0, right: 0, borderBottomWidth: 2.5, borderRightWidth: 2.5 },
] as const;

function PulsingCorners() {
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 1100, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, []);

  return (
    <>
      {CORNER_DEFS.map((corner, i) => (
        <Animated.View
          key={i}
          style={[styles.corner, corner, { borderColor: Colors.primaryGreen, opacity: pulse }]}
        />
      ))}
    </>
  );
}

// ── Capture ring ──────────────────────────────────────────────────────────────
function CaptureRing({ active }: { active: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    if (!active) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(scale, { toValue: 1.40, duration: 1600, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 0, duration: 1600, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(scale, { toValue: 1, duration: 0, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 0.45, duration: 0, useNativeDriver: true }),
        ]),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [active]);

  if (!active) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: 86,
        height: 86,
        borderRadius: 43,
        borderWidth: 1.5,
        borderColor: Colors.primaryGreen,
        opacity,
        transform: [{ scale }],
      }}
    />
  );
}


// ── Permission screen ─────────────────────────────────────────────────────────
function PermissionScreen({ onRequest, title, text, btnLabel }: {
  onRequest: () => void;
  title: string;
  text: string;
  btnLabel: string;
}) {
  return (
    <SafeAreaView style={styles.permissionContainer} edges={['top', 'bottom']}>
      <Stethoscope size={56} color={Colors.darkGreen} />
      <Text style={styles.permissionTitle}>{title}</Text>
      <Text style={styles.permissionText}>{text}</Text>
      <TouchableOpacity style={styles.permissionBtn} onPress={onRequest} activeOpacity={0.85}>
        <LinearGradient colors={['#2D6A4F', '#143026']} style={styles.permissionGradient}>
          <Text style={styles.permissionBtnText}>{btnLabel}</Text>
        </LinearGradient>
      </TouchableOpacity>
    </SafeAreaView>
  );
}

// ── Diagnosis loading screen ──────────────────────────────────────────────────
const STEPS_DEF = [
  { emoji: '🔍', key: 'diagnose.step1' as const },
  { emoji: '🐛', key: 'diagnose.step2' as const },
  { emoji: '💧', key: 'diagnose.step3' as const },
  { emoji: '📚', key: 'diagnose.step4' as const },
  { emoji: '🩺', key: 'diagnose.step5' as const },
];

function DiagnosisLoading({
  uri,
  apiDone,
  onComplete,
  t,
}: {
  uri: string;
  apiDone: boolean;
  onComplete: () => void;
  t: (key: any) => string;
}) {
  const { height: SCREEN_H } = useMemo(() => Dimensions.get('window'), []);
  const PHOTO_H = SCREEN_H * 0.45;

  const [rm, setRm]               = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [doneSteps, setDoneSteps]  = useState<Set<number>>(new Set());
  const [isDone, setIsDone]        = useState(false);
  const [dotCount, setDotCount]    = useState(1);

  const stepRef         = useRef(0);
  const normalTimers    = useRef<ReturnType<typeof setTimeout>[]>([]);
  const finishTimers    = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Reanimated shared values
  const kbScale   = useSharedValue(1);
  const beamY     = useSharedValue(0);
  const shimmerX  = useSharedValue(-SCREEN_W);
  const breathOp  = useSharedValue(1);
  const progVal   = useSharedValue(0);
  const ringScale = useSharedValue(1);
  const ringOp    = useSharedValue(0.55);

  // Per-step entrance (5 steps, hooks called at top level)
  const op0 = useSharedValue(0); const ty0 = useSharedValue(14);
  const op1 = useSharedValue(0); const ty1 = useSharedValue(14);
  const op2 = useSharedValue(0); const ty2 = useSharedValue(14);
  const op3 = useSharedValue(0); const ty3 = useSharedValue(14);
  const op4 = useSharedValue(0); const ty4 = useSharedValue(14);

  const stepStyle0 = useAnimatedStyle(() => ({ opacity: op0.value, transform: [{ translateY: ty0.value }] }));
  const stepStyle1 = useAnimatedStyle(() => ({ opacity: op1.value, transform: [{ translateY: ty1.value }] }));
  const stepStyle2 = useAnimatedStyle(() => ({ opacity: op2.value, transform: [{ translateY: ty2.value }] }));
  const stepStyle3 = useAnimatedStyle(() => ({ opacity: op3.value, transform: [{ translateY: ty3.value }] }));
  const stepStyle4 = useAnimatedStyle(() => ({ opacity: op4.value, transform: [{ translateY: ty4.value }] }));

  const stepOps    = [op0, op1, op2, op3, op4];
  const stepTys    = [ty0, ty1, ty2, ty3, ty4];
  const stepStyles = [stepStyle0, stepStyle1, stepStyle2, stepStyle3, stepStyle4];

  const photoStyle   = useAnimatedStyle(() => ({ transform: [{ scale: kbScale.value }] }));
  const beamStyle    = useAnimatedStyle(() => ({ transform: [{ translateY: beamY.value }] }));
  const shimmerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shimmerX.value }, { rotate: '18deg' }] }));
  const headStyle    = useAnimatedStyle(() => ({ opacity: breathOp.value }));
  const progStyle    = useAnimatedStyle(() => ({ width: `${progVal.value * 100}%` as any }));
  const ringStyle    = useAnimatedStyle(() => ({ transform: [{ scale: ringScale.value }], opacity: ringOp.value }));

  const showStep = useCallback((idx: number, instant = false) => {
    if (instant) { stepOps[idx].value = 1; stepTys[idx].value = 0; return; }
    stepOps[idx].value = withTiming(1, { duration: 260 });
    stepTys[idx].value = withTiming(0, { duration: 280, easing: Easing.out(Easing.quad) });
  }, []);

  const advanceStep = useCallback(() => {
    const done = stepRef.current;
    const next = done + 1;
    setDoneSteps(prev => { const n = new Set(prev); n.add(done); return n; });
    stepRef.current = next;
    setCurrentStep(next);
    showStep(next);
    progVal.value = withTiming(Math.min(0.9, (next + 1) / 5 * 0.9), { duration: 300 });
    Haptics.selectionAsync().catch(() => {});
  }, [showStep]);

  // Mount: check reduce-motion, start photo animations, schedule step advances
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(reducedMotion => {
      setRm(reducedMotion);

      if (reducedMotion) {
        // Show all steps immediately at final state
        for (let i = 0; i < 5; i++) showStep(i, true);
        progVal.value = 0.18;
      } else {
        showStep(0);
        progVal.value = withTiming(0.18, { duration: 300 });

        // Ken Burns: scale 1 → 1.08 over 8s, loop reverse
        kbScale.value = withRepeat(
          withTiming(1.08, { duration: 8000, easing: Easing.inOut(Easing.ease) }),
          -1, true
        );

        // Scanner beam: top → bottom → top in 2.2s total (1.1s each way)
        beamY.value = withRepeat(
          withTiming(PHOTO_H, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
          -1, true
        );

        // Shimmer diagonal sweep every 3s (1.2s sweep + 1.8s pause)
        shimmerX.value = withRepeat(
          withSequence(
            withTiming(SCREEN_W * 1.5, { duration: 1200, easing: Easing.out(Easing.ease) }),
            withDelay(1800, withTiming(-SCREEN_W, { duration: 0 })),
          ),
          -1, false
        );

        // Headline breathing opacity
        breathOp.value = withRepeat(
          withSequence(
            withTiming(0.45, { duration: 1600 }),
            withTiming(1, { duration: 1600 }),
          ),
          -1, false
        );

        // Pulsing ring behind active emoji
        ringScale.value = withRepeat(
          withSequence(withTiming(1.45, { duration: 850 }), withTiming(1, { duration: 850 })),
          -1, false
        );
        ringOp.value = withRepeat(
          withSequence(withTiming(0, { duration: 850 }), withTiming(0.55, { duration: 850 })),
          -1, false
        );
      }

      // Schedule steps 0→1→2→3; step 4 stays active until API responds
      for (let i = 0; i < 4; i++) {
        const timer = setTimeout(advanceStep, (i + 1) * (reducedMotion ? 80 : 1800));
        normalTimers.current.push(timer);
      }
    });

    return () => { normalTimers.current.forEach(clearTimeout); };
  }, []);

  // Animated dot counter
  useEffect(() => {
    if (rm) return;
    const interval = setInterval(() => setDotCount(c => (c % 3) + 1), 500);
    return () => clearInterval(interval);
  }, [rm]);

  // When API is done: cancel normal timers, fast-finish remaining steps, then navigate
  useEffect(() => {
    if (!apiDone) return;

    // Cancel pending step timers
    normalTimers.current.forEach(clearTimeout);
    normalTimers.current = [];

    const stepsLeft = 4 - stepRef.current; // steps needed to reach step 4
    let delay = 0;
    for (let i = 0; i < stepsLeft; i++) {
      delay += 150;
      const t = setTimeout(advanceStep, delay);
      finishTimers.current.push(t);
    }

    // After all steps shown, mark done and navigate
    delay += 400;
    const doneTimer = setTimeout(() => {
      setIsDone(true);
      progVal.value = withTiming(1, { duration: 350 });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setTimeout(onComplete, 350);
    }, delay);
    finishTimers.current.push(doneTimer);

    return () => { finishTimers.current.forEach(clearTimeout); };
  }, [apiDone]);

  const dots = '.'.repeat(dotCount);

  return (
    <View style={[dlSS.container, { backgroundColor: Colors.lightMintBg }]}>
      {/* Photo card */}
      <View style={[dlSS.photoCard, { height: PHOTO_H }]}>
        <Reanimated.View style={[{ flex: 1 }, photoStyle]}>
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        </Reanimated.View>

        {/* Scanner beam */}
        {!rm && (
          <Reanimated.View pointerEvents="none" style={[dlSS.beamWrap, beamStyle]}>
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.72)', 'rgba(200,255,230,0.55)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={dlSS.beamLine}
            />
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.10)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={dlSS.beamTrail}
            />
          </Reanimated.View>
        )}

        {/* Diagonal shimmer */}
        {!rm && (
          <Reanimated.View pointerEvents="none" style={[dlSS.shimmerWrap, shimmerStyle]}>
            <LinearGradient
              colors={['transparent', 'rgba(255,255,255,0.20)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={dlSS.shimmer}
            />
          </Reanimated.View>
        )}
      </View>

      {/* AI steps */}
      <View style={dlSS.stepsContainer}>
        <Reanimated.Text style={[dlSS.headline, headStyle]}>
          {t('diagnose.analyzing')}
        </Reanimated.Text>

        <View style={dlSS.stepsList}>
          {STEPS_DEF.map((step, i) => {
            const isActive  = i === currentStep && !isDone;
            const isDoneStep = doneSteps.has(i);
            return (
              <Reanimated.View key={i} style={[dlSS.stepRow, stepStyles[i]]}>
                {/* Emoji with optional pulsing ring */}
                <View style={dlSS.emojiWrap}>
                  {isActive && !rm && (
                    <Reanimated.View style={[dlSS.pulseRing, ringStyle]} />
                  )}
                  <Text style={dlSS.stepEmoji}>{step.emoji}</Text>
                </View>

                {/* Label */}
                <Text
                  style={[
                    dlSS.stepLabel,
                    isActive  && dlSS.stepLabelActive,
                    isDoneStep && dlSS.stepLabelDone,
                  ]}
                  numberOfLines={2}
                >
                  {t(step.key)}{isActive && !rm ? dots : ''}
                </Text>

                {/* Checkmark for done steps */}
                {isDoneStep && (
                  <Text style={dlSS.checkmark}>✓</Text>
                )}
              </Reanimated.View>
            );
          })}
        </View>

        {/* Progress bar */}
        <View style={dlSS.progTrack}>
          <Reanimated.View style={[dlSS.progFill, progStyle]} />
        </View>
      </View>
    </View>
  );
}

// ── Main screen ───────────────────────────────────────────────────────────────
export default function DiagnoseScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const { diagnose } = usePlantDiagnosis();
  const { t } = useLocale();
  const insets = useSafeAreaInsets();

  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [capturedBase64, setCapturedBase64] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [isAnalysing, setIsAnalysing] = useState(false);
  const [apiDone, setApiDone] = useState(false);

  // Pre-loaded image from home screen gallery picker
  useEffect(() => {
    const uri = pendingImageStore.getUri();
    const b64 = pendingImageStore.getBase64();
    if (uri && b64) {
      setCapturedUri(uri);
      setCapturedBase64(b64);
      pendingImageStore.clear();
    }
  }, []);

  const handleCapture = async () => {
    if (!cameraRef.current || !cameraReady) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({ base64: false, quality: 0.9, exif: false });
      if (!photo) return;
      const apiBase64 = await resizeForAPI(photo.uri, photo.width, photo.height);
      setCapturedUri(photo.uri);
      setCapturedBase64(apiBase64);
    } catch {
      Alert.alert(t('common.error'), t('identify.captureError'));
    }
  };

  const handlePickFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t('identify.galleryPermissionTitle'), t('identify.galleryPermissionText'));
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.5,
      base64: false,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    const apiBase64 = await resizeForAPI(asset.uri, asset.width, asset.height);
    setCapturedUri(asset.uri);
    setCapturedBase64(apiBase64);
  };

  const handleDiagnose = async () => {
    if (!capturedBase64 || !capturedUri) return;
    setIsAnalysing(true);
    setApiDone(false);
    const result = await diagnose(capturedBase64);
    if (!result) { setIsAnalysing(false); return; }
    diagnosisStore.set(result, capturedUri);
    setApiDone(true); // signal DiagnosisLoading to finish steps then navigate
  };

  const handleRetake = () => {
    setCapturedUri(null);
    setCapturedBase64(null);
  };

  const hasPreloaded = capturedUri !== null;

  if (!hasPreloaded) {
    if (!permission) return <View style={styles.bg} />;
    if (!permission.granted) {
      return (
        <PermissionScreen
          onRequest={requestPermission}
          title={t('identify.permissionTitle')}
          text={t('identify.permissionText')}
          btnLabel={t('identify.grantPermission')}
        />
      );
    }
  }

  // ── Loading / analysis state ──────────────────────────────────────────────
  if (isAnalysing && capturedUri) {
    return (
      <DiagnosisLoading
        uri={capturedUri}
        apiDone={apiDone}
        onComplete={() => router.push('/diagnosis-result')}
        t={t}
      />
    );
  }

  // ── Preview (after capture) ───────────────────────────────────────────────
  if (capturedUri) {
    return (
      <View style={styles.bg}>
        <Image source={{ uri: capturedUri }} style={styles.preview} resizeMode="contain" />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.72)']}
          style={styles.previewOverlay}
        />
        <TouchableOpacity
          onPress={handleRetake}
          style={[styles.backBtn, { position: 'absolute', top: insets.top + 16, left: 16, zIndex: 20 }]}
          activeOpacity={0.8}
        >
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
            <Path d="M15 18L9 12L15 6" stroke="white" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </TouchableOpacity>
        <SafeAreaView style={StyleSheet.absoluteFill} edges={['bottom']} pointerEvents="box-none">
          <View style={styles.previewActions}>
            <Text style={styles.previewHint}>{t('diagnose.previewHint')}</Text>
            <TouchableOpacity style={styles.identifyBtn} onPress={handleDiagnose} activeOpacity={0.88}>
              <LinearGradient
                colors={['#2D6A4F', '#143026']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.identifyGradient}
              >
                <Stethoscope size={20} color="#fff" />
                <Text style={styles.identifyText}>{t('diagnose.analyzeButton')}</Text>
              </LinearGradient>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleRetake} style={styles.retakeBtn} activeOpacity={0.8}>
              <Text style={styles.retakeText}>{t('diagnose.retake')}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  // ── Camera view ───────────────────────────────────────────────────────────
  return (
    <View style={styles.bg}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        mode="picture"
        onCameraReady={() => setCameraReady(true)}
      />

      <LinearGradient
        colors={['rgba(0,0,0,0.60)', 'transparent']}
        style={styles.topGradient}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.70)']}
        style={styles.bottomGradient}
        pointerEvents="none"
      />

      <SafeAreaView style={StyleSheet.absoluteFill} edges={['top', 'bottom']}>
        {/* Top bar */}
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.8}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path d="M15 18L9 12L15 6" stroke="white" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </TouchableOpacity>
          <Text style={styles.topBarTitle}>{t('diagnose.title')}</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Focus frame */}
        <View style={styles.frameContainer} pointerEvents="none">
          <View style={styles.frame}>
            <PulsingCorners />
            <ScanLine />
          </View>
          <Text style={styles.frameHint}>{t('identify.centerPlant')}</Text>
        </View>

        {/* Bottom controls */}
        <View style={styles.controls}>
          <TouchableOpacity onPress={handlePickFromGallery} style={styles.sideBtn} activeOpacity={0.8}>
            <Svg width={26} height={26} viewBox="0 0 24 24" fill="none">
              <Path d="M19 3H5C3.9 3 3 3.9 3 5V19C3 20.1 3.9 21 5 21H19C20.1 21 21 20.1 21 19V5C21 3.9 20.1 3 19 3Z" stroke="white" strokeWidth={1.8} />
              <Circle cx="8.5" cy="8.5" r="1.5" fill="white" />
              <Path d="M21 15L16 10L5 21" stroke="white" strokeWidth={1.8} strokeLinecap="round" />
            </Svg>
            <Text style={styles.sideBtnLabel}>{t('identify.gallery')}</Text>
          </TouchableOpacity>

          <View style={styles.captureWrap}>
            <CaptureRing active={cameraReady} />
            <TouchableOpacity
              onPress={handleCapture}
              style={styles.captureOuter}
              activeOpacity={0.85}
              disabled={!cameraReady}
            >
              <LinearGradient colors={['#2D6A4F', '#143026']} style={styles.captureInner}>
                <Stethoscope size={22} color="rgba(255,255,255,0.85)" />
              </LinearGradient>
            </TouchableOpacity>
          </View>

          <View style={{ width: 60 }} />
        </View>
      </SafeAreaView>
    </View>
  );
}

// ── DiagnosisLoading styles ───────────────────────────────────────────────────
const dlSS = StyleSheet.create({
  container:    { flex: 1, paddingTop: 0 },
  photoCard:    { marginHorizontal: 16, marginTop: 56, borderRadius: 24, overflow: 'hidden' },
  beamWrap:     { position: 'absolute', left: 0, right: 0, top: 0 },
  beamLine:     { height: 3 },
  beamTrail:    { height: 60, marginTop: -3 },
  shimmerWrap:  { position: 'absolute', top: -120, bottom: -120, left: 0, width: 60 },
  shimmer:      { flex: 1 },
  stepsContainer: { flex: 1, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 24, justifyContent: 'space-between' },
  headline:     { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold', marginBottom: 14, textAlign: 'center', letterSpacing: -0.2 },
  stepsList:    { flex: 1, gap: 10, justifyContent: 'center' },
  stepRow:      { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emojiWrap:    { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  pulseRing:    { position: 'absolute', width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.primaryGreen + '30' },
  stepEmoji:    { fontSize: 22, lineHeight: 28 },
  stepLabel:    { flex: 1, fontSize: 14, color: Colors.textSecondary, fontFamily: 'Inter_400Regular', lineHeight: 20 },
  stepLabelActive: { fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold' },
  stepLabelDone:   { color: Colors.primaryGreen },
  checkmark:    { fontSize: 13, color: Colors.primaryGreen, fontFamily: 'Inter_600SemiBold', marginLeft: 2 },
  progTrack:    { height: 3, backgroundColor: Colors.cardBorder, borderRadius: 2, marginTop: 12, overflow: 'hidden' },
  progFill:     { height: '100%', backgroundColor: Colors.primaryGreen, borderRadius: 2 },
});

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: '#000' },
  permissionContainer: {
    flex: 1, backgroundColor: Colors.lightMintBg,
    alignItems: 'center', justifyContent: 'center',
    padding: 32, gap: 16,
  },
  permissionTitle: { fontSize: 24, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold', textAlign: 'center' },
  permissionText: { fontSize: 15, color: Colors.textMuted, textAlign: 'center', lineHeight: 22, fontFamily: 'Inter_400Regular' },
  permissionBtn: { borderRadius: 14, marginTop: 8, shadowColor: Colors.darkGreen, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 10, elevation: 5 },
  permissionGradient: { paddingVertical: 16, paddingHorizontal: 32, borderRadius: 14, alignItems: 'center' },
  permissionBtnText: { color: '#fff', fontSize: 16, fontWeight: '700', fontFamily: 'Inter_700Bold' },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.42)', alignItems: 'center', justifyContent: 'center' },
  topGradient: { position: 'absolute', top: 0, left: 0, right: 0, height: 140 },
  bottomGradient: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 260 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12 },
  topBarTitle: { color: '#fff', fontSize: 17, fontWeight: '700', fontFamily: 'Inter_700Bold' },
  frameContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, marginTop: -40 },
  frame: { width: FRAME_SIZE, height: FRAME_SIZE, position: 'relative', overflow: 'hidden' },
  corner: { position: 'absolute', width: 28, height: 28, borderRadius: 2 },
  frameHint: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontFamily: 'Inter_400Regular', letterSpacing: 0.3 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingBottom: 24, paddingHorizontal: 20 },
  sideBtn: { alignItems: 'center', gap: 6, width: 60 },
  sideBtnLabel: { color: 'rgba(255,255,255,0.78)', fontSize: 11, fontFamily: 'Inter_400Regular' },
  captureWrap: { width: 110, height: 110, alignItems: 'center', justifyContent: 'center' },
  captureOuter: { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: 'rgba(255,255,255,0.45)', padding: 3, shadowColor: Colors.primaryGreen, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 14, elevation: 8 },
  captureInner: { flex: 1, borderRadius: 35, alignItems: 'center', justifyContent: 'center' },
  // Preview
  preview: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  previewOverlay: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 260 },
  previewActions: { position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center', paddingHorizontal: 24, gap: 14 },
  previewHint: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontFamily: 'Inter_400Regular', textAlign: 'center' },
  identifyBtn: { alignSelf: 'stretch', borderRadius: 14, shadowColor: Colors.darkGreen, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 12, elevation: 6 },
  identifyGradient: { paddingVertical: 18, borderRadius: 14, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10 },
  identifyText: { color: '#fff', fontSize: 17, fontWeight: '700', fontFamily: 'Inter_700Bold', letterSpacing: 0.4 },
  retakeBtn: { paddingVertical: 8 },
  retakeText: { color: 'rgba(255,255,255,0.68)', fontSize: 14, fontFamily: 'Inter_400Regular', textDecorationLine: 'underline' },
});
