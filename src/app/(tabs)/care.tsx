import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { Droplets, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import {
  useCareSchedule,
  parseSuggestedInterval,
  nextDueDate,
  overdueDays,
  isWateredToday,
  type CareTask,
} from '@/hooks/useCareSchedule';
import { usePlantCollection, type SavedPlant } from '@/hooks/usePlantCollection';
import { useLocale } from '@/hooks/useLocale';
import { resolveImageUri } from '@/utils/resolveImageUri';
import { Colors } from '@/constants/colors';
import { formatTime, getAmLabel, getPmLabel, uses12h } from '@/utils/timeFormat';

// ─── Scene constants ─────────────────────────────────────────────────────────

const SCENE_W = 260;
const SCENE_H = 250;
const CAN_W   = 130;
const PLANT_W = 170;
const PLANT_H = 205; // Math.round(SCENE_H * 0.82)
const GRAVITY = 480; // px/s²
// Rose centre in scene coords when can is tilted -28° — tune visually
const TILTED_ROSE_X = 143;
const TILTED_ROSE_Y = 59;
// y in scene where water reaches the leaves
const LEAF_Y = 155;

const SPARKLE_POS = [
  { x: 82,  y: 100 },
  { x: 115, y: 88  },
  { x: 100, y: 118 },
] as const;

// 30 particles — deterministic trajectories computed once at module level
const PARTICLE_TRAJ: ReadonlyArray<{
  vx: number; vy: number; ox: number; h: number; dur: number; delay: number; reps: number;
}> = Array.from({ length: 30 }, (_, i) => {
  const dur   = 520 + (i % 7) * 26; // 520–676ms
  const delay = i * 45;              // 0–1305ms stagger
  const reps  = Math.max(1, Math.floor((2500 - delay) / dur));
  return {
    vx:   -(55 + (i % 7) * 6),  // -55 to -91 px/s
    vy:    50 + (i % 5) * 10,   // 50–90 px/s downward
    ox:   (i % 9 - 4) * 2,      // ±8px spread across rose face
    h:     7 + (i % 5),          // 7–11px height
    dur, delay, reps,
  };
});

// Physics worklet — receives plain numbers, safe on UI thread
function computeDropStyle(
  prog: number,
  vx: number, vy: number, ox: number, h: number, durMs: number,
): object {
  'worklet';
  if (prog <= 0) return { opacity: 0, left: -20, top: -20, width: 0, height: 0 };
  const t = prog * durMs / 1000;
  const x = vx * t + ox;
  const y = vy * t + 0.5 * GRAVITY * t * t;
  const velY = vy + GRAVITY * t;
  const angle = Math.atan2(velY, vx) * (180 / Math.PI) + 90;
  const dist  = LEAF_Y - (TILTED_ROSE_Y + y);
  const fade  = dist < 30 ? Math.max(0, dist / 30) : 1;
  const fi    = prog < 0.12 ? prog / 0.12 : 1;
  return {
    left:   TILTED_ROSE_X + x - 1.5,
    top:    TILTED_ROSE_Y + y,
    height: h,
    transform: [{ rotate: `${angle}deg` }],
    opacity: Math.max(0, fi * fade * 0.85),
  };
}

// ─── Watering Scene ──────────────────────────────────────────────────────────

function WateringScene({
  play,
  reduced = false,
  style,
}: {
  play: boolean;
  reduced?: boolean;
  style?: object;
}) {
  const canTy      = useSharedValue(0);
  const canRot     = useSharedValue(0);
  const canSway    = useSharedValue(0);
  const dryOpacity = useSharedValue(1);
  const revealH    = useSharedValue(0);
  const plantScale = useSharedValue(1);
  const sp0 = useSharedValue(0);
  const sp1 = useSharedValue(0);
  const sp2 = useSharedValue(0);

  // 30 particle progress values (0→1 each cycle)
  const p0  = useSharedValue(0); const p1  = useSharedValue(0);
  const p2  = useSharedValue(0); const p3  = useSharedValue(0);
  const p4  = useSharedValue(0); const p5  = useSharedValue(0);
  const p6  = useSharedValue(0); const p7  = useSharedValue(0);
  const p8  = useSharedValue(0); const p9  = useSharedValue(0);
  const p10 = useSharedValue(0); const p11 = useSharedValue(0);
  const p12 = useSharedValue(0); const p13 = useSharedValue(0);
  const p14 = useSharedValue(0); const p15 = useSharedValue(0);
  const p16 = useSharedValue(0); const p17 = useSharedValue(0);
  const p18 = useSharedValue(0); const p19 = useSharedValue(0);
  const p20 = useSharedValue(0); const p21 = useSharedValue(0);
  const p22 = useSharedValue(0); const p23 = useSharedValue(0);
  const p24 = useSharedValue(0); const p25 = useSharedValue(0);
  const p26 = useSharedValue(0); const p27 = useSharedValue(0);
  const p28 = useSharedValue(0); const p29 = useSharedValue(0);

  const pSvs = [p0,p1,p2,p3,p4,p5,p6,p7,p8,p9,p10,p11,p12,p13,p14,
                p15,p16,p17,p18,p19,p20,p21,p22,p23,p24,p25,p26,p27,p28,p29];

  // Capture trajectory values as plain numbers so worklet closures are reliable
  const { vx: vx0,  vy: vy0,  ox: ox0,  h: h0,  dur: dur0  } = PARTICLE_TRAJ[0];
  const { vx: vx1,  vy: vy1,  ox: ox1,  h: h1,  dur: dur1  } = PARTICLE_TRAJ[1];
  const { vx: vx2,  vy: vy2,  ox: ox2,  h: h2,  dur: dur2  } = PARTICLE_TRAJ[2];
  const { vx: vx3,  vy: vy3,  ox: ox3,  h: h3,  dur: dur3  } = PARTICLE_TRAJ[3];
  const { vx: vx4,  vy: vy4,  ox: ox4,  h: h4,  dur: dur4  } = PARTICLE_TRAJ[4];
  const { vx: vx5,  vy: vy5,  ox: ox5,  h: h5,  dur: dur5  } = PARTICLE_TRAJ[5];
  const { vx: vx6,  vy: vy6,  ox: ox6,  h: h6,  dur: dur6  } = PARTICLE_TRAJ[6];
  const { vx: vx7,  vy: vy7,  ox: ox7,  h: h7,  dur: dur7  } = PARTICLE_TRAJ[7];
  const { vx: vx8,  vy: vy8,  ox: ox8,  h: h8,  dur: dur8  } = PARTICLE_TRAJ[8];
  const { vx: vx9,  vy: vy9,  ox: ox9,  h: h9,  dur: dur9  } = PARTICLE_TRAJ[9];
  const { vx: vx10, vy: vy10, ox: ox10, h: h10, dur: dur10 } = PARTICLE_TRAJ[10];
  const { vx: vx11, vy: vy11, ox: ox11, h: h11, dur: dur11 } = PARTICLE_TRAJ[11];
  const { vx: vx12, vy: vy12, ox: ox12, h: h12, dur: dur12 } = PARTICLE_TRAJ[12];
  const { vx: vx13, vy: vy13, ox: ox13, h: h13, dur: dur13 } = PARTICLE_TRAJ[13];
  const { vx: vx14, vy: vy14, ox: ox14, h: h14, dur: dur14 } = PARTICLE_TRAJ[14];
  const { vx: vx15, vy: vy15, ox: ox15, h: h15, dur: dur15 } = PARTICLE_TRAJ[15];
  const { vx: vx16, vy: vy16, ox: ox16, h: h16, dur: dur16 } = PARTICLE_TRAJ[16];
  const { vx: vx17, vy: vy17, ox: ox17, h: h17, dur: dur17 } = PARTICLE_TRAJ[17];
  const { vx: vx18, vy: vy18, ox: ox18, h: h18, dur: dur18 } = PARTICLE_TRAJ[18];
  const { vx: vx19, vy: vy19, ox: ox19, h: h19, dur: dur19 } = PARTICLE_TRAJ[19];
  const { vx: vx20, vy: vy20, ox: ox20, h: h20, dur: dur20 } = PARTICLE_TRAJ[20];
  const { vx: vx21, vy: vy21, ox: ox21, h: h21, dur: dur21 } = PARTICLE_TRAJ[21];
  const { vx: vx22, vy: vy22, ox: ox22, h: h22, dur: dur22 } = PARTICLE_TRAJ[22];
  const { vx: vx23, vy: vy23, ox: ox23, h: h23, dur: dur23 } = PARTICLE_TRAJ[23];
  const { vx: vx24, vy: vy24, ox: ox24, h: h24, dur: dur24 } = PARTICLE_TRAJ[24];
  const { vx: vx25, vy: vy25, ox: ox25, h: h25, dur: dur25 } = PARTICLE_TRAJ[25];
  const { vx: vx26, vy: vy26, ox: ox26, h: h26, dur: dur26 } = PARTICLE_TRAJ[26];
  const { vx: vx27, vy: vy27, ox: ox27, h: h27, dur: dur27 } = PARTICLE_TRAJ[27];
  const { vx: vx28, vy: vy28, ox: ox28, h: h28, dur: dur28 } = PARTICLE_TRAJ[28];
  const { vx: vx29, vy: vy29, ox: ox29, h: h29, dur: dur29 } = PARTICLE_TRAJ[29];

  const canStyle     = useAnimatedStyle(() => ({
    transform: [
      { translateY: canTy.value },
      { translateX: 55 },
      { rotate: `${canRot.value + canSway.value}deg` },
      { translateX: -55 },
    ],
  }));
  const dryStyle     = useAnimatedStyle(() => ({ opacity: dryOpacity.value }));
  const revealStyle  = useAnimatedStyle(() => ({ height: revealH.value }));
  const scaleStyle   = useAnimatedStyle(() => ({ transform: [{ scaleY: plantScale.value }] }));
  const sp0s = useAnimatedStyle(() => ({ opacity: sp0.value }));
  const sp1s = useAnimatedStyle(() => ({ opacity: sp1.value }));
  const sp2s = useAnimatedStyle(() => ({ opacity: sp2.value }));
  const sparkStyles  = [sp0s, sp1s, sp2s];

  const st0  = useAnimatedStyle(() => computeDropStyle(p0.value,  vx0,  vy0,  ox0,  h0,  dur0));
  const st1  = useAnimatedStyle(() => computeDropStyle(p1.value,  vx1,  vy1,  ox1,  h1,  dur1));
  const st2  = useAnimatedStyle(() => computeDropStyle(p2.value,  vx2,  vy2,  ox2,  h2,  dur2));
  const st3  = useAnimatedStyle(() => computeDropStyle(p3.value,  vx3,  vy3,  ox3,  h3,  dur3));
  const st4  = useAnimatedStyle(() => computeDropStyle(p4.value,  vx4,  vy4,  ox4,  h4,  dur4));
  const st5  = useAnimatedStyle(() => computeDropStyle(p5.value,  vx5,  vy5,  ox5,  h5,  dur5));
  const st6  = useAnimatedStyle(() => computeDropStyle(p6.value,  vx6,  vy6,  ox6,  h6,  dur6));
  const st7  = useAnimatedStyle(() => computeDropStyle(p7.value,  vx7,  vy7,  ox7,  h7,  dur7));
  const st8  = useAnimatedStyle(() => computeDropStyle(p8.value,  vx8,  vy8,  ox8,  h8,  dur8));
  const st9  = useAnimatedStyle(() => computeDropStyle(p9.value,  vx9,  vy9,  ox9,  h9,  dur9));
  const st10 = useAnimatedStyle(() => computeDropStyle(p10.value, vx10, vy10, ox10, h10, dur10));
  const st11 = useAnimatedStyle(() => computeDropStyle(p11.value, vx11, vy11, ox11, h11, dur11));
  const st12 = useAnimatedStyle(() => computeDropStyle(p12.value, vx12, vy12, ox12, h12, dur12));
  const st13 = useAnimatedStyle(() => computeDropStyle(p13.value, vx13, vy13, ox13, h13, dur13));
  const st14 = useAnimatedStyle(() => computeDropStyle(p14.value, vx14, vy14, ox14, h14, dur14));
  const st15 = useAnimatedStyle(() => computeDropStyle(p15.value, vx15, vy15, ox15, h15, dur15));
  const st16 = useAnimatedStyle(() => computeDropStyle(p16.value, vx16, vy16, ox16, h16, dur16));
  const st17 = useAnimatedStyle(() => computeDropStyle(p17.value, vx17, vy17, ox17, h17, dur17));
  const st18 = useAnimatedStyle(() => computeDropStyle(p18.value, vx18, vy18, ox18, h18, dur18));
  const st19 = useAnimatedStyle(() => computeDropStyle(p19.value, vx19, vy19, ox19, h19, dur19));
  const st20 = useAnimatedStyle(() => computeDropStyle(p20.value, vx20, vy20, ox20, h20, dur20));
  const st21 = useAnimatedStyle(() => computeDropStyle(p21.value, vx21, vy21, ox21, h21, dur21));
  const st22 = useAnimatedStyle(() => computeDropStyle(p22.value, vx22, vy22, ox22, h22, dur22));
  const st23 = useAnimatedStyle(() => computeDropStyle(p23.value, vx23, vy23, ox23, h23, dur23));
  const st24 = useAnimatedStyle(() => computeDropStyle(p24.value, vx24, vy24, ox24, h24, dur24));
  const st25 = useAnimatedStyle(() => computeDropStyle(p25.value, vx25, vy25, ox25, h25, dur25));
  const st26 = useAnimatedStyle(() => computeDropStyle(p26.value, vx26, vy26, ox26, h26, dur26));
  const st27 = useAnimatedStyle(() => computeDropStyle(p27.value, vx27, vy27, ox27, h27, dur27));
  const st28 = useAnimatedStyle(() => computeDropStyle(p28.value, vx28, vy28, ox28, h28, dur28));
  const st29 = useAnimatedStyle(() => computeDropStyle(p29.value, vx29, vy29, ox29, h29, dur29));
  const dropStyles = [st0,st1,st2,st3,st4,st5,st6,st7,st8,st9,st10,st11,st12,st13,st14,
                      st15,st16,st17,st18,st19,st20,st21,st22,st23,st24,st25,st26,st27,st28,st29];

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const alive  = useRef(false);

  const resetAll = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    cancelAnimation(canTy); cancelAnimation(canRot); cancelAnimation(canSway);
    cancelAnimation(dryOpacity); cancelAnimation(revealH); cancelAnimation(plantScale);
    cancelAnimation(sp0); cancelAnimation(sp1); cancelAnimation(sp2);
    pSvs.forEach((p) => { cancelAnimation(p); p.value = 0; });
    canTy.value = 0; canRot.value = 0; canSway.value = 0;
    dryOpacity.value = 1; revealH.value = 0; plantScale.value = 1;
    sp0.value = 0; sp1.value = 0; sp2.value = 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!play) { alive.current = false; resetAll(); return; }

    resetAll();
    alive.current = true;

    if (reduced) {
      revealH.value    = PLANT_H;
      dryOpacity.value = 0;
      return;
    }

    const sched = (fn: () => void, ms: number) => {
      const id = setTimeout(() => { if (alive.current) fn(); }, ms);
      timers.current.push(id);
    };

    // 1. Can lifts + tilts (finishes at ~700ms)
    canTy.value = withTiming(-6, { duration: 300, easing: Easing.out(Easing.quad) });
    sched(() => {
      canRot.value = withTiming(-28, { duration: 600, easing: Easing.inOut(Easing.quad) });
    }, 100);

    // 2. Can sways while pouring
    sched(() => {
      canSway.value = withRepeat(
        withSequence(
          withTiming( 2, { duration: 450, easing: Easing.inOut(Easing.quad) }),
          withTiming(-2, { duration: 450, easing: Easing.inOut(Easing.quad) }),
        ),
        -1, false,
      );
    }, 700);

    // 3. Particles start at t=700ms (after can finishes tilting)
    //    Each particle uses withDelay for its own stagger within the shower
    sched(() => {
      if (!alive.current) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      PARTICLE_TRAJ.forEach((traj, i) => {
        pSvs[i].value = withDelay(
          traj.delay,
          withRepeat(
            withTiming(1, { duration: traj.dur, easing: Easing.in(Easing.quad) }),
            traj.reps, false,
          ),
        );
      });
    }, 700);

    // 4. Bottom-up reveal at t=1300ms (~0.6s after first drop hits leaves)
    sched(() => {
      revealH.value    = withTiming(PLANT_H, { duration: 1400, easing: Easing.out(Easing.cubic) });
      dryOpacity.value = withTiming(0,       { duration: 1400 });
    }, 1300);

    // 5. Spring bounce + success haptic + sparkles at t=2700ms (reveal done)
    sched(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      plantScale.value = withSequence(
        withTiming(1.04, { duration: 160 }),
        withSpring(1, { damping: 10, stiffness: 200 }),
      );
      [sp0, sp1, sp2].forEach((sv, i) => {
        const id = setTimeout(() => {
          if (alive.current)
            sv.value = withSequence(
              withTiming(1, { duration: 110 }),
              withTiming(0, { duration: 300 }),
            );
        }, i * 110);
        timers.current.push(id);
      });
    }, 2700);

    // 6. Can untilts at t=3200ms, particles already done
    sched(() => {
      cancelAnimation(canSway);
      pSvs.forEach((p) => { cancelAnimation(p); p.value = 0; });
      canSway.value = withTiming(0,  { duration: 300 });
      canRot.value  = withTiming(0,  { duration: 500, easing: Easing.out(Easing.quad) });
      canTy.value   = withTiming(0,  { duration: 400 });
    }, 3200);

    return () => {
      alive.current = false;
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, reduced]);

  return (
    <View style={[ss.sceneContainer, style as object]} pointerEvents="none">
      {/* Dry plant — fades out as reveal grows */}
      <Reanimated.View style={[ss.plantWrap, dryStyle]}>
        <Image
          source={require('../../../assets/images/care-plant-dry.png')}
          style={ss.plantImg}
          resizeMode="contain"
        />
      </Reanimated.View>

      {/* Healthy plant — bottom-up wipe reveal + subtle bounce */}
      <Reanimated.View style={[ss.plantWrap, scaleStyle]}>
        <Reanimated.View style={[ss.plantRevealClip, revealStyle]}>
          <Image
            source={require('../../../assets/images/care-plant.png')}
            style={ss.plantRevealImg}
            resizeMode="contain"
          />
        </Reanimated.View>
      </Reanimated.View>

      {/* Watering can */}
      <Reanimated.View style={[ss.canWrap, canStyle]}>
        <Image
          source={require('../../../assets/images/care-can.png')}
          style={ss.canImg}
          resizeMode="contain"
        />
      </Reanimated.View>

      {/* Sparkles */}
      {!reduced && SPARKLE_POS.map((pos, i) => (
        <Reanimated.View key={i} style={[ss.sparkle, sparkStyles[i], { left: pos.x, top: pos.y }]}>
          <Text style={ss.sparkleEmoji}>✨</Text>
        </Reanimated.View>
      ))}

      {/* Particle overlay — rendered last so water appears above plant + can */}
      {!reduced && (
        <View style={ss.particleOverlay} pointerEvents="none">
          {dropStyles.map((sty, i) => (
            <Reanimated.View key={i} style={[ss.waterDrop, sty]} />
          ))}
        </View>
      )}
    </View>
  );
}

// ─── Progress Ring ─────────────────────────────────────────────────────────

function ProgressRing({ done, total, reduced, t }: { done: number; total: number; reduced: boolean; t: (k: string, p?: Record<string, unknown>) => string }) {
  const SIZE = 120;
  const STROKE = 10;
  const R = (SIZE - STROKE) / 2;
  const CIRCUMFERENCE = 2 * Math.PI * R;
  const anim = useRef(new Animated.Value(0)).current;
  const allDone = total > 0 && done >= total;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: total > 0 ? done / total : 0,
      duration: 600,
      useNativeDriver: false,
    }).start();
  }, [done, total]);

  const dashOffset = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [CIRCUMFERENCE, 0],
  });

  return (
    <View style={ss.ringWrap}>
      <Svg width={SIZE} height={SIZE}>
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          stroke={Colors.cardBorder}
          strokeWidth={STROKE}
          fill="none"
        />
        <AnimatedCircle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          stroke={allDone ? Colors.darkGreen : Colors.primaryGreen}
          strokeWidth={STROKE}
          fill="none"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          rotation={-90}
          origin={`${SIZE / 2}, ${SIZE / 2}`}
        />
      </Svg>
      <View style={ss.ringCenter}>
        <Text style={ss.ringEmoji}>🌿</Text>
      </View>
      <Text style={ss.ringLabel}>
        {allDone
          ? t('care.allHappy')
          : t('care.progressRing')
              .replace('{done}', String(done))
              .replace('{total}', String(total))}
      </Text>
      {allDone && (
        <View style={ss.celebrationWrap}>
          <WateringScene play={allDone} reduced={reduced} />
        </View>
      )}
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// ─── Week Strip ─────────────────────────────────────────────────────────────

function WeekStrip({
  weekDays,
  selectedDay,
  tasks,
  locale,
  onSelect,
}: {
  weekDays: Date[];
  selectedDay: number;
  tasks: CareTask[];
  locale: string;
  onSelect: (offset: number) => void;
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const hasTasks = (d: Date) => {
    const dc = new Date(d);
    dc.setHours(0, 0, 0, 0);
    return tasks.some((task) => {
      const due = nextDueDate(task);
      due.setHours(0, 0, 0, 0);
      return due.getTime() === dc.getTime();
    });
  };

  return (
    <View style={ss.weekStrip}>
      {weekDays.map((d, i) => {
        const offset = i - 3;
        const isSelected = offset === selectedDay;
        const isToday = d.getTime() === today.getTime();
        const dayLabel = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d);
        const dot = hasTasks(d);
        return (
          <TouchableOpacity
            key={i}
            style={[ss.dayBtn, isSelected && ss.dayBtnSelected]}
            onPress={() => {
              onSelect(offset);
              Haptics.selectionAsync().catch(() => {});
            }}
            activeOpacity={0.7}
          >
            <Text style={[ss.dayLetter, isSelected && ss.dayLetterSelected]}>
              {dayLabel.slice(0, 2)}
            </Text>
            <Text style={[ss.dayNum, isSelected && ss.dayNumSelected, isToday && !isSelected && ss.dayNumToday]}>
              {d.getDate()}
            </Text>
            {dot ? <View style={ss.dayDot} /> : <View style={ss.dayDotSpacer} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─── Task Card ───────────────────────────────────────────────────────────────

function TaskCard({
  task,
  plant,
  index,
  reducedMotion,
  locale,
  onWater,
  onLongPress,
  t,
}: {
  task: CareTask;
  plant: SavedPlant | undefined;
  index: number;
  reducedMotion: boolean;
  locale: string;
  onWater: (task: CareTask, name: string) => void;
  onLongPress: (task: CareTask, plant: SavedPlant | undefined) => void;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const watered = isWateredToday(task);
  const od = overdueDays(task);
  const plantName = plant?.name ?? '—';
  const imageUri = plant ? resolveImageUri(plant.imageUri) : null;

  let chipText = t('care.dueToday');
  let chipBg = Colors.primaryGreen + '26';
  let chipColor = Colors.darkGreen;
  if (watered) {
    chipText = t('care.done');
    chipBg = Colors.mintMid;
    chipColor = Colors.textMuted;
  } else if (od > 0) {
    chipText = t('care.overdueNDays').replace('{n}', String(od));
    chipBg = '#FEF3C7';
    chipColor = '#B45309';
  }

  const entering = reducedMotion ? undefined : FadeInDown.delay(index * 80).duration(300);

  return (
    <Reanimated.View entering={entering}>
      <TouchableOpacity
        style={ss.card}
        activeOpacity={0.9}
        onLongPress={() => onLongPress(task, plant)}
        delayLongPress={350}
      >
        <View style={ss.cardLeft}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={ss.plantImg} resizeMode="cover" />
          ) : (
            <View style={[ss.plantImg, ss.plantImgPlaceholder]}>
              <Text style={{ fontSize: 20 }}>🌿</Text>
            </View>
          )}
        </View>
        <View style={ss.cardMid}>
          <Text style={ss.cardName} numberOfLines={1}>{plantName}</Text>
          <Text style={ss.cardSub}>
            {t('care.everyNDays').replace('{n}', String(task.intervalDays))}
          </Text>
          <View style={[ss.chip, { backgroundColor: chipBg }]}>
            <Text style={[ss.chipText, { color: chipColor }]}>{chipText}</Text>
          </View>
          <Text style={ss.cardTime}>{formatTime(task.reminderHour, task.reminderMinute, locale)}</Text>
        </View>
        <Reanimated.View style={animStyle}>
          <Pressable
            style={[ss.waterBtn, watered && ss.waterBtnDone]}
            disabled={watered}
            onPress={() => onWater(task, plantName)}
            onPressIn={() => { scale.value = withSpring(0.9, { damping: 12, stiffness: 300 }); }}
            onPressOut={() => { scale.value = withSpring(1, { damping: 12, stiffness: 300 }); }}
          >
            <Droplets size={22} color={Colors.white} strokeWidth={2} />
          </Pressable>
        </Reanimated.View>
      </TouchableOpacity>
    </Reanimated.View>
  );
}

// ─── Upcoming Row ────────────────────────────────────────────────────────────

function UpcomingRow({
  task,
  plant,
  locale,
  t,
}: {
  task: CareTask;
  plant: SavedPlant | undefined;
  locale: string;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const due = nextDueDate(task);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  const daysUntil = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const imageUri = plant ? resolveImageUri(plant.imageUri) : null;

  const dueLabel =
    daysUntil === 1
      ? t('care.in1Day')
      : t('care.inNDays').replace('{n}', String(daysUntil));

  return (
    <View style={ss.upcomingRow}>
      {imageUri ? (
        <Image source={{ uri: imageUri }} style={ss.upcomingImg} resizeMode="cover" />
      ) : (
        <View style={[ss.upcomingImg, ss.plantImgPlaceholder]}>
          <Text style={{ fontSize: 14 }}>🌿</Text>
        </View>
      )}
      <Text style={ss.upcomingName} numberOfLines={1}>{plant?.name ?? '—'}</Text>
      <Text style={ss.upcomingDue}>{dueLabel} · {formatTime(task.reminderHour, task.reminderMinute, locale)}</Text>
    </View>
  );
}

// ─── Empty State ─────────────────────────────────────────────────────────────

function EmptyState({
  plants,
  reduced,
  play,
  onAdd,
  onReplay,
  t,
}: {
  plants: SavedPlant[];
  reduced: boolean;
  play: boolean;
  onAdd: () => void;
  onReplay: () => void;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const router = useRouter();
  return (
    <View style={ss.emptyWrap}>
      <TouchableOpacity onPress={onReplay} activeOpacity={0.9}>
        <WateringScene play={play} reduced={reduced} />
      </TouchableOpacity>
      <Text style={ss.emptyTitle}>{t('care.emptyTitle')}</Text>
      <Text style={ss.emptyText}>{t('care.emptyText')}</Text>
      {plants.length > 0 ? (
        <TouchableOpacity style={ss.emptyBtn} onPress={onAdd} activeOpacity={0.85}>
          <Text style={ss.emptyBtnText}>{t('care.addReminder')}</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          style={ss.emptyBtn}
          onPress={() => router.push('/(tabs)/collection')}
          activeOpacity={0.85}
        >
          <Text style={ss.emptyBtnText}>{t('care.goToCollection')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ─── Undo Toast ───────────────────────────────────────────────────────────────

function UndoToast({ plantName, onUndo, t }: { plantName: string; onUndo: () => void; t: (k: string, p?: Record<string, unknown>) => string }) {
  return (
    <View style={ss.toast} pointerEvents="box-none">
      <Text style={ss.toastText}>
        {t('care.wateredToast').replace('{plant}', plantName)}
      </Text>
      <TouchableOpacity onPress={onUndo}>
        <Text style={ss.toastUndo}>{t('care.undo')}</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Plant Pick Card ─────────────────────────────────────────────────────────

function PlantPickCard({
  item,
  selected,
  onPress,
}: {
  item: SavedPlant;
  selected: boolean;
  onPress: () => void;
}) {
  const [imgError, setImgError] = useState(false);
  const uri = resolveImageUri(item.imageUri);
  return (
    <TouchableOpacity
      style={[ss.plantPickCard, selected && ss.plantPickCardSel]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      {imgError ? (
        <View style={[ss.plantPickImg, ss.plantPickImgPlaceholder]}>
          <Text style={ss.plantPickPlaceholderEmoji}>🌿</Text>
        </View>
      ) : (
        <Image
          source={{ uri }}
          style={ss.plantPickImg}
          resizeMode="cover"
          onError={() => setImgError(true)}
        />
      )}
      <Text style={ss.plantPickName} numberOfLines={2}>{item.name}</Text>
    </TouchableOpacity>
  );
}

// ─── Add Reminder Sheet ──────────────────────────────────────────────────────

function AddReminderSheet({
  visible,
  plants,
  preselectedPlantId,
  onClose,
  onSave,
  locale,
  t,
}: {
  visible: boolean;
  plants: SavedPlant[];
  preselectedPlantId?: string;
  onClose: () => void;
  onSave: (task: Omit<CareTask, 'id' | 'history' | 'notificationId'>, plantName: string) => Promise<void>;
  locale: string;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const router = useRouter();
  const [selectedPlantId, setSelectedPlantId] = useState<string | undefined>(preselectedPlantId);
  const [intervalDays, setIntervalDays] = useState(7);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [saving, setSaving] = useState(false);
  const is12h = uses12h(locale);

  useEffect(() => {
    if (visible) {
      setSelectedPlantId(preselectedPlantId);
      const plant = plants.find((p) => p.id === preselectedPlantId);
      if (plant) setIntervalDays(parseSuggestedInterval(plant.watering ?? ''));
    }
  }, [visible, preselectedPlantId]);

  const handleSave = async () => {
    if (!selectedPlantId) {
      Alert.alert('', t('care.selectPlant'));
      return;
    }
    const plant = plants.find((p) => p.id === selectedPlantId);
    if (!plant) return;
    setSaving(true);
    await onSave(
      {
        plantId: selectedPlantId,
        intervalDays,
        reminderHour: hour,
        reminderMinute: minute,
        lastWatered: null,
        enabled: true,
      },
      plant.name
    );
    setSaving(false);
  };

  const MINUTES = [0, 15, 30, 45];
  const nextMinute = () => {
    const idx = MINUTES.indexOf(minute);
    setMinute(MINUTES[(idx + 1) % MINUTES.length]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };
  const prevMinute = () => {
    const idx = MINUTES.indexOf(minute);
    setMinute(MINUTES[(idx - 1 + MINUTES.length) % MINUTES.length]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={ss.backdrop} activeOpacity={1} onPress={onClose} />
      <View style={ss.sheet}>
        <View style={ss.sheetHandle} />
        <Text style={ss.sheetTitle}>{t('care.newReminderTitle')}</Text>

        {/* Plant picker */}
        <Text style={ss.sheetSection}>{t('care.selectPlant')}</Text>
        {plants.length === 0 ? (
          <View style={ss.noPlantsWrap}>
            <Text style={ss.noPlantsText}>{t('care.noPlants')}</Text>
            <TouchableOpacity
              style={ss.noPlantsBtn}
              onPress={() => { onClose(); router.push('/(tabs)/collection'); }}
            >
              <Text style={ss.noPlantsBtnText}>{t('care.goToCollection')}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={plants}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyExtractor={(p) => p.id}
            style={{ marginBottom: 16 }}
            contentContainerStyle={{ gap: 10, paddingHorizontal: 2 }}
            renderItem={({ item }) => (
              <PlantPickCard
                item={item}
                selected={item.id === selectedPlantId}
                onPress={() => {
                  setSelectedPlantId(item.id);
                  setIntervalDays(parseSuggestedInterval(item.watering ?? ''));
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                }}
              />
            )}
          />
        )}

        {/* Interval stepper */}
        <Text style={ss.sheetSection}>{t('care.interval')}</Text>
        <View style={ss.stepper}>
          <TouchableOpacity
            style={ss.stepperBtn}
            onPress={() => {
              setIntervalDays((v) => Math.max(1, v - 1));
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            }}
          >
            <Text style={ss.stepperBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={ss.stepperVal}>
            {t('care.everyNDays').replace('{n}', String(intervalDays))}
          </Text>
          <TouchableOpacity
            style={ss.stepperBtn}
            onPress={() => {
              setIntervalDays((v) => Math.min(30, v + 1));
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            }}
          >
            <Text style={ss.stepperBtnText}>+</Text>
          </TouchableOpacity>
        </View>

        {/* Time picker */}
        <Text style={ss.sheetSection}>{t('care.time')}</Text>
        <View style={ss.timePicker}>
          {/* Hour */}
          <View style={ss.timeUnit}>
            <TouchableOpacity onPress={() => { setHour((h) => (h + 1) % 24); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); }}>
              <Text style={ss.timeArrow}>▲</Text>
            </TouchableOpacity>
            <Text style={ss.timeVal}>
              {is12h
                ? String(hour === 0 ? 12 : hour > 12 ? hour - 12 : hour)
                : String(hour).padStart(2, '0')}
            </Text>
            <TouchableOpacity onPress={() => { setHour((h) => (h - 1 + 24) % 24); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); }}>
              <Text style={ss.timeArrow}>▼</Text>
            </TouchableOpacity>
          </View>
          <Text style={ss.timeSep}>:</Text>
          {/* Minute */}
          <View style={ss.timeUnit}>
            <TouchableOpacity onPress={nextMinute}>
              <Text style={ss.timeArrow}>▲</Text>
            </TouchableOpacity>
            <Text style={ss.timeVal}>{String(minute).padStart(2, '0')}</Text>
            <TouchableOpacity onPress={prevMinute}>
              <Text style={ss.timeArrow}>▼</Text>
            </TouchableOpacity>
          </View>
          {/* AM/PM pill for 12-hour locales */}
          {is12h && (
            <TouchableOpacity
              style={ss.amPmPill}
              onPress={() => {
                setHour((h) => (h < 12 ? h + 12 : h - 12));
                Haptics.selectionAsync().catch(() => {});
              }}
              activeOpacity={0.75}
            >
              <Text style={ss.amPmText}>
                {hour < 12 ? getAmLabel(locale) : getPmLabel(locale)}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Save */}
        <TouchableOpacity
          style={[ss.saveBtn, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.85}
        >
          <Text style={ss.saveBtnText}>{t('common.save')}</Text>
        </TouchableOpacity>

        <View style={{ height: Platform.OS === 'ios' ? 24 : 8 }} />
      </View>
    </Modal>
  );
}

// ─── Main Screen ─────────────────────────────────────────────────────────────

export default function CareScreen() {
  const {
    tasks,
    loading,
    addTask,
    markWatered,
    revertWatered,
    deleteTask,
    toggleEnabled,
    requestPermission,
  } = useCareSchedule();
  const { plants } = usePlantCollection();
  const { t, locale } = useLocale();
  const { openFor } = useLocalSearchParams<{ openFor?: string }>();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [scenePlaying, setScenePlaying] = useState(false);
  const [selectedDay, setSelectedDay] = useState(0);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [preselectedPlantId, setPreselectedPlantId] = useState<string | undefined>();
  const [undoToast, setUndoToast] = useState<{
    taskId: string;
    plantName: string;
    prevLW: string | null;
    prevHistory: string[];
  } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openForHandled = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion);
  }, []);

  useFocusEffect(useCallback(() => {
    setScenePlaying(true);
    return () => setScenePlaying(false);
  }, []));

  // Auto-open sheet when navigated from plant-detail
  useEffect(() => {
    if (openFor && !openForHandled.current) {
      openForHandled.current = true;
      setPreselectedPlantId(openFor);
      setSheetVisible(true);
    }
  }, [openFor]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() + (i - 3));
    return d;
  });

  const selectedDate = weekDays[selectedDay + 3];

  const todayTasks = (() => {
    if (selectedDay !== 0) {
      const selD = new Date(selectedDate);
      selD.setHours(0, 0, 0, 0);
      return tasks.filter((task) => {
        const due = nextDueDate(task);
        due.setHours(0, 0, 0, 0);
        return due.getTime() === selD.getTime();
      });
    }
    return tasks.filter((task) => {
      const due = nextDueDate(task);
      due.setHours(0, 0, 0, 0);
      return due <= today;
    });
  })();

  const upcomingTasks = selectedDay === 0
    ? tasks.filter((task) => {
        const due = nextDueDate(task);
        due.setHours(0, 0, 0, 0);
        const future = new Date(today);
        future.setDate(future.getDate() + 8);
        return due > today && due < future;
      })
    : [];

  const doneCount = tasks.filter((t) => isWateredToday(t)).length;
  const totalCount = todayTasks.length;

  const headerDate = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(selectedDate);

  const handleWater = useCallback(
    async (task: CareTask, plantName: string) => {
      const prevLW = task.lastWatered;
      const prevHistory = [...task.history];
      await markWatered(task.id, plantName);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (undoTimer.current) clearTimeout(undoTimer.current);
      setUndoToast({ taskId: task.id, plantName, prevLW, prevHistory });
      undoTimer.current = setTimeout(() => setUndoToast(null), 4000);
    },
    [markWatered]
  );

  const handleUndo = useCallback(async () => {
    if (!undoToast) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    await revertWatered(undoToast.taskId, undoToast.prevLW, undoToast.prevHistory, undoToast.plantName);
    setUndoToast(null);
  }, [undoToast, revertWatered]);

  const getPlant = (plantId: string): SavedPlant | undefined =>
    plants.find((p) => p.id === plantId);

  const openAddSheet = (plantId?: string) => {
    setPreselectedPlantId(plantId);
    setSheetVisible(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handleLongPress = (task: CareTask, plant: SavedPlant | undefined) => {
    const name = plant?.name ?? '—';
    Alert.alert(name, '', [
      {
        text: t('care.editReminder'),
        onPress: () => openAddSheet(task.plantId),
      },
      {
        text: task.enabled ? t('care.pauseReminder') : t('care.resumeReminder'),
        onPress: () => toggleEnabled(task.id, name),
      },
      {
        text: t('care.deleteReminder'),
        style: 'destructive',
        onPress: () => deleteTask(task.id),
      },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  return (
    <SafeAreaView style={ss.safe} edges={['top']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={ss.scroll}
      >
        {/* Header */}
        <View style={ss.header}>
          <Text style={ss.headerTitle}>{t('care.header')}</Text>
          <Text style={ss.headerDate}>{headerDate}</Text>
        </View>

        {/* Progress ring */}
        {tasks.length > 0 && (
          <ProgressRing done={doneCount} total={totalCount} reduced={reducedMotion} t={t} />
        )}

        {/* Week strip */}
        {tasks.length > 0 && (
          <WeekStrip
            weekDays={weekDays}
            selectedDay={selectedDay}
            tasks={tasks}
            locale={locale}
            onSelect={setSelectedDay}
          />
        )}

        {/* Today / selected day section */}
        {todayTasks.length > 0 && (
          <View style={ss.section}>
            <Text style={ss.sectionTitle}>
              {selectedDay === 0 ? t('care.todaySection') : headerDate}
            </Text>
            {todayTasks.map((task, i) => (
              <TaskCard
                key={task.id}
                task={task}
                plant={getPlant(task.plantId)}
                index={i}
                reducedMotion={reducedMotion}
                locale={locale}
                onWater={handleWater}
                onLongPress={handleLongPress}
                t={t}
              />
            ))}
          </View>
        )}

        {/* Upcoming section */}
        {selectedDay === 0 && upcomingTasks.length > 0 && (
          <View style={ss.section}>
            <Text style={ss.sectionTitle}>{t('care.upcomingSection')}</Text>
            <View style={ss.upcomingCard}>
              {upcomingTasks.map((task, i) => (
                <View key={task.id}>
                  {i > 0 && <View style={ss.upcomingDivider} />}
                  <UpcomingRow task={task} plant={getPlant(task.plantId)} locale={locale} t={t} />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Empty state */}
        {tasks.length === 0 && !loading && (
          <EmptyState
            plants={plants}
            reduced={reducedMotion}
            play={scenePlaying}
            onAdd={() => openAddSheet()}
            onReplay={() => {
              setScenePlaying(false);
              setTimeout(() => setScenePlaying(true), 80);
            }}
            t={t}
          />
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* FAB */}
      <TouchableOpacity style={ss.fab} onPress={() => openAddSheet()} activeOpacity={0.85}>
        <Plus size={24} color={Colors.white} strokeWidth={2.5} />
      </TouchableOpacity>

      {/* Undo Toast */}
      {undoToast && (
        <UndoToast plantName={undoToast.plantName} onUndo={handleUndo} t={t} />
      )}

      {/* Add Reminder Sheet */}
      <AddReminderSheet
        visible={sheetVisible}
        plants={plants}
        preselectedPlantId={preselectedPlantId}
        onClose={() => setSheetVisible(false)}
        onSave={async (taskData, plantName) => {
          await requestPermission();
          await addTask(taskData, plantName);
          setSheetVisible(false);
        }}
        locale={locale}
        t={t}
      />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const ss = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.lightMintBg },
  scroll: { paddingBottom: 24 },

  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  headerTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    letterSpacing: -0.5,
  },
  headerDate: {
    fontSize: 14,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
    textTransform: 'capitalize',
  },

  // Progress ring
  ringWrap: { alignItems: 'center', marginVertical: 16 },
  ringCenter: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  ringEmoji: { fontSize: 28 },
  ringLabel: {
    marginTop: 8,
    fontSize: 14,
    color: Colors.textSecondary,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
  },

  // Week strip
  weekStrip: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginHorizontal: 16,
    marginBottom: 12,
    backgroundColor: Colors.white,
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  dayBtn: {
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 14,
    minWidth: 36,
  },
  dayBtnSelected: { backgroundColor: Colors.darkGreen },
  dayLetter: {
    fontSize: 11,
    color: Colors.textMuted,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 0.3,
  },
  dayLetterSelected: { color: Colors.white },
  dayNum: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    marginTop: 2,
  },
  dayNumSelected: { color: Colors.white },
  dayNumToday: { color: Colors.primaryGreen },
  dayDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.primaryGreen,
    marginTop: 3,
  },
  dayDotSpacer: { width: 5, height: 5, marginTop: 3 },

  // Section
  section: { marginHorizontal: 16, marginBottom: 16 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    marginBottom: 10,
  },

  // Task card
  card: {
    backgroundColor: Colors.white,
    borderRadius: 20,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
  },
  cardLeft: {},
  cardMid: { flex: 1, gap: 4 },
  cardName: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },
  cardSub: { fontSize: 12, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },
  chip: {
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 2,
  },
  chipText: { fontSize: 12, fontWeight: '600', fontFamily: 'Inter_600SemiBold' },
  plantImg: { width: 48, height: 48, borderRadius: 14 },
  plantImgPlaceholder: {
    backgroundColor: Colors.mintMid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waterBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.darkGreen,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.shadowGreen,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  waterBtnDone: { opacity: 0.4 },

  // Upcoming
  upcomingCard: {
    backgroundColor: Colors.white,
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
  },
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  upcomingImg: { width: 36, height: 36, borderRadius: 10 },
  upcomingName: {
    flex: 1,
    fontSize: 14,
    color: Colors.textSecondary,
    fontFamily: 'Inter_600SemiBold',
  },
  upcomingDue: { fontSize: 13, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },
  upcomingDivider: { height: 1, backgroundColor: Colors.cardBorder, marginHorizontal: 16 },

  // Empty state
  emptyWrap: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 24, gap: 12 },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyBtn: {
    marginTop: 8,
    backgroundColor: Colors.darkGreen,
    borderRadius: 14,
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  emptyBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.white,
    fontFamily: 'Inter_600SemiBold',
  },

  // Toast
  toast: {
    position: 'absolute',
    bottom: 100,
    left: 20,
    right: 20,
    backgroundColor: Colors.white,
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
  },
  toastText: { fontSize: 14, color: Colors.textPrimary, fontFamily: 'Inter_400Regular', flex: 1 },
  toastUndo: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.darkGreen,
    fontFamily: 'Inter_700Bold',
    marginLeft: 12,
  },

  // FAB
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.darkGreen,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.shadowDeep,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },

  // Sheet
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  sheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
    maxHeight: '80%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.cardBorder,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    marginBottom: 20,
  },
  sheetSection: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textMuted,
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },

  // Plant picker
  plantPickCard: {
    width: 72,
    alignItems: 'center',
    gap: 6,
    padding: 4,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  plantPickCardSel: { borderColor: Colors.primaryGreen, backgroundColor: Colors.mintMid },
  plantPickImg: { width: 56, height: 56, borderRadius: 14 },
  plantPickName: {
    fontSize: 11,
    color: Colors.textSecondary,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
    lineHeight: 14,
  },

  // No plants in sheet
  noPlantsWrap: { alignItems: 'center', paddingVertical: 16, gap: 10, marginBottom: 16 },
  noPlantsText: { fontSize: 14, color: Colors.textMuted, fontFamily: 'Inter_400Regular', textAlign: 'center' },
  noPlantsBtn: {
    backgroundColor: Colors.mintMid,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noPlantsBtnText: { fontSize: 13, color: Colors.darkGreen, fontFamily: 'Inter_600SemiBold' },

  // Stepper
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.lightMintBg,
    borderRadius: 14,
    padding: 4,
    marginBottom: 20,
    gap: 4,
  },
  stepperBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  stepperBtnText: { fontSize: 20, color: Colors.darkGreen, fontFamily: 'Inter_700Bold' },
  stepperVal: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },

  // Time picker
  timePicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 24,
  },
  timeUnit: { alignItems: 'center', gap: 4 },
  timeArrow: { fontSize: 16, color: Colors.textMuted, paddingHorizontal: 8 },
  timeVal: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    minWidth: 60,
    textAlign: 'center',
  },
  timeSep: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },

  // Save button
  saveBtn: {
    backgroundColor: Colors.darkGreen,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.white,
    fontFamily: 'Inter_700Bold',
  },

  // Time shown on cards
  cardTime: { fontSize: 11, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },

  // Watering scene
  sceneContainer: {
    width: SCENE_W,
    height: SCENE_H,
    position: 'relative',
    alignSelf: 'center',
  },
  plantWrap: {
    position: 'absolute',
    bottom: 0,
    left: (SCENE_W - PLANT_W) / 2,
    width: PLANT_W,
    height: PLANT_H,
  },
  plantImg: { width: PLANT_W, height: PLANT_H },
  // Bottom-up wipe clip for healthy plant
  plantRevealClip: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    // height is animated from 0 → PLANT_H
  },
  plantRevealImg: {
    position: 'absolute',
    bottom: 0,
    width: PLANT_W,
    height: PLANT_H,
  },
  canWrap: {
    position: 'absolute',
    right: 0,
    top: -20,
    width: CAN_W,
  },
  canImg: { width: CAN_W, height: 90 },
  waterDrop: {
    position: 'absolute',
    width: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(120,190,230,0.85)',
  },
  // Particle overlay — covers scene, rendered on top of plant and can
  particleOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 10,
  },
  sparkle: { position: 'absolute' },
  sparkleEmoji: { fontSize: 14 },
  // Celebration scene in ring area (scaled down, no layout growth)
  celebrationWrap: {
    transform: [{ scale: 0.5 }],
    marginVertical: -(SCENE_H / 4),
    alignSelf: 'center',
  },

  // Plant picker placeholder (image failed / missing)
  plantPickImgPlaceholder: {
    backgroundColor: '#C8EDDA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  plantPickPlaceholderEmoji: { fontSize: 20, opacity: 0.6 },

  // AM/PM pill in 12h time picker
  amPmPill: {
    marginLeft: 8,
    backgroundColor: Colors.mintMid,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1.5,
    borderColor: Colors.primaryGreen,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 56,
  },
  amPmText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.darkGreen,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
});
