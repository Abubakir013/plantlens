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
const PLANT_H = Math.round(SCENE_H * 0.82); // 205
// Physics
const GRAVITY = 480; // px/s²
// Rose centre in scene coords — tune these to match the asset visually
const ROSE_X  = 136;
const ROSE_Y  = 20;
// y where water hits leaves
const LEAF_Y  = 155;

const SPARKLE_POS = [
  { x: 82,  y: 100 },
  { x: 115, y: 88  },
  { x: 100, y: 118 },
] as const;

// Pre-planned spawn events [spawnMs, slot(0–12), vx, vy, ox, oy, h, durS]
const WATER_SPAWNS: Array<[number, number, number, number, number, number, number, number]> = [
  // Ramp in (0–300ms)
  [0,    0, -62, 68,  0,  0,  9, 0.63],
  [140,  1, -78, 56,  4,  2,  8, 0.59],
  [270,  2, -55, 74, -3,  1, 10, 0.64],
  // Full flow (300–1900ms)
  [300,  3, -70, 60,  2,  0,  8, 0.60],
  [380,  4, -85, 50,  5,  1,  7, 0.57],
  [460,  5, -58, 72, -5,  0, 10, 0.65],
  [540,  6, -73, 58, -1,  2,  8, 0.60],
  [620,  7, -68, 64,  3,  0,  9, 0.62],
  [700,  8, -50, 78, -4,  1,  8, 0.63],
  [780,  9, -80, 54,  6,  0,  7, 0.58],
  [860, 10, -65, 70,  0,  2, 10, 0.64],
  [940, 11, -72, 58, -2,  0,  8, 0.60],
  [1020,12, -57, 74,  5,  1,  9, 0.63],
  [1100, 0, -84, 50, -3,  0,  7, 0.57],
  [1180, 1, -66, 66,  2,  2,  9, 0.61],
  [1260, 2, -78, 56, -5,  1,  8, 0.59],
  [1340, 3, -53, 76,  4,  0, 10, 0.65],
  [1420, 4, -69, 62,  0,  0,  8, 0.61],
  [1500, 5, -82, 52,  3,  1,  7, 0.57],
  [1580, 6, -61, 70, -2,  2,  9, 0.63],
  [1660, 7, -75, 58,  5,  0,  8, 0.60],
  [1740, 8, -58, 72, -4,  1, 10, 0.64],
  [1820, 9, -70, 60,  1,  0,  8, 0.61],
  // Taper (1900–2500ms)
  [1960,10, -66, 62,  2,  1,  8, 0.60],
  [2150,11, -74, 54, -2,  0,  7, 0.57],
  [2320,12, -60, 70,  1,  2,  9, 0.62],
];

interface PCfg { vx: number; vy: number; ox: number; oy: number; h: number; dur: number; active: boolean; }
const P_DEF: PCfg = { vx: 0, vy: 0, ox: 0, oy: 0, h: 8, dur: 0.6, active: false };

function pStyle(prog: number, cfg: PCfg): object {
  'worklet';
  if (!cfg.active || prog <= 0) return { opacity: 0, left: -20, top: -20, width: 0, height: 0 };
  const t = prog * cfg.dur;
  const x = cfg.vx * t + cfg.ox;
  const y = cfg.vy * t + 0.5 * GRAVITY * t * t + cfg.oy;
  const velY = cfg.vy + GRAVITY * t;
  const angle = Math.atan2(velY, cfg.vx) * (180 / Math.PI) + 90;
  const dist = LEAF_Y - (ROSE_Y + y);
  const fade = dist < 28 ? Math.max(0, dist / 28) : 1;
  const fi   = prog < 0.14 ? prog / 0.14 : 1;
  return {
    left: ROSE_X + x - 1.25,
    top:  ROSE_Y + y,
    height: cfg.h,
    transform: [{ rotate: `${angle}deg` }],
    opacity: Math.max(0, fi * fade * 0.78),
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
  const plantCross = useSharedValue(0);
  const plantScale = useSharedValue(0.94);
  const sp0 = useSharedValue(0);
  const sp1 = useSharedValue(0);
  const sp2 = useSharedValue(0);

  // 13 particle slots — 2 shared values each
  const prog0  = useSharedValue(0); const cfg0  = useSharedValue<PCfg>(P_DEF);
  const prog1  = useSharedValue(0); const cfg1  = useSharedValue<PCfg>(P_DEF);
  const prog2  = useSharedValue(0); const cfg2  = useSharedValue<PCfg>(P_DEF);
  const prog3  = useSharedValue(0); const cfg3  = useSharedValue<PCfg>(P_DEF);
  const prog4  = useSharedValue(0); const cfg4  = useSharedValue<PCfg>(P_DEF);
  const prog5  = useSharedValue(0); const cfg5  = useSharedValue<PCfg>(P_DEF);
  const prog6  = useSharedValue(0); const cfg6  = useSharedValue<PCfg>(P_DEF);
  const prog7  = useSharedValue(0); const cfg7  = useSharedValue<PCfg>(P_DEF);
  const prog8  = useSharedValue(0); const cfg8  = useSharedValue<PCfg>(P_DEF);
  const prog9  = useSharedValue(0); const cfg9  = useSharedValue<PCfg>(P_DEF);
  const prog10 = useSharedValue(0); const cfg10 = useSharedValue<PCfg>(P_DEF);
  const prog11 = useSharedValue(0); const cfg11 = useSharedValue<PCfg>(P_DEF);
  const prog12 = useSharedValue(0); const cfg12 = useSharedValue<PCfg>(P_DEF);

  const progSvs = [prog0,prog1,prog2,prog3,prog4,prog5,prog6,prog7,prog8,prog9,prog10,prog11,prog12];
  const cfgSvs  = [cfg0, cfg1, cfg2, cfg3, cfg4, cfg5, cfg6, cfg7, cfg8, cfg9, cfg10, cfg11, cfg12];

  const canStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: canTy.value },
      { translateX: 55 },
      { rotate: `${canRot.value + canSway.value}deg` },
      { translateX: -55 },
    ],
  }));
  const dryStyle     = useAnimatedStyle(() => ({ opacity: 1 - plantCross.value }));
  const healthyStyle = useAnimatedStyle(() => ({
    opacity: plantCross.value,
    transform: [
      { translateY: PLANT_H * 0.5 * (1 - plantScale.value) },
      { scaleY: plantScale.value },
    ],
  }));
  const sp0s = useAnimatedStyle(() => ({ opacity: sp0.value }));
  const sp1s = useAnimatedStyle(() => ({ opacity: sp1.value }));
  const sp2s = useAnimatedStyle(() => ({ opacity: sp2.value }));
  const sparkStyles = [sp0s, sp1s, sp2s];

  const sty0  = useAnimatedStyle(() => pStyle(prog0.value,  cfg0.value));
  const sty1  = useAnimatedStyle(() => pStyle(prog1.value,  cfg1.value));
  const sty2  = useAnimatedStyle(() => pStyle(prog2.value,  cfg2.value));
  const sty3  = useAnimatedStyle(() => pStyle(prog3.value,  cfg3.value));
  const sty4  = useAnimatedStyle(() => pStyle(prog4.value,  cfg4.value));
  const sty5  = useAnimatedStyle(() => pStyle(prog5.value,  cfg5.value));
  const sty6  = useAnimatedStyle(() => pStyle(prog6.value,  cfg6.value));
  const sty7  = useAnimatedStyle(() => pStyle(prog7.value,  cfg7.value));
  const sty8  = useAnimatedStyle(() => pStyle(prog8.value,  cfg8.value));
  const sty9  = useAnimatedStyle(() => pStyle(prog9.value,  cfg9.value));
  const sty10 = useAnimatedStyle(() => pStyle(prog10.value, cfg10.value));
  const sty11 = useAnimatedStyle(() => pStyle(prog11.value, cfg11.value));
  const sty12 = useAnimatedStyle(() => pStyle(prog12.value, cfg12.value));
  const dropStyles = [sty0,sty1,sty2,sty3,sty4,sty5,sty6,sty7,sty8,sty9,sty10,sty11,sty12];

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const alive  = useRef(false);

  const resetAll = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    cancelAnimation(canTy); cancelAnimation(canRot); cancelAnimation(canSway);
    cancelAnimation(plantCross); cancelAnimation(plantScale);
    cancelAnimation(sp0); cancelAnimation(sp1); cancelAnimation(sp2);
    progSvs.forEach((p) => { cancelAnimation(p); p.value = 0; });
    cfgSvs.forEach((c)  => { c.value = { ...P_DEF }; });
    canTy.value = 0; canRot.value = 0; canSway.value = 0;
    plantCross.value = 0; plantScale.value = 0.94;
    sp0.value = 0; sp1.value = 0; sp2.value = 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!play) { alive.current = false; resetAll(); return; }

    resetAll();
    alive.current = true;

    if (reduced) {
      plantCross.value = 1;
      plantScale.value = 1;
      return;
    }

    const sched = (fn: () => void, ms: number) => {
      const id = setTimeout(() => { if (alive.current) fn(); }, ms);
      timers.current.push(id);
    };

    // 1. Can lifts + tilts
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

    // 3. Particle shower
    WATER_SPAWNS.forEach(([t, si, vx, vy, ox, oy, h, dur]) => {
      sched(() => {
        cfgSvs[si].value = { vx, vy, ox, oy, h, dur, active: true };
        progSvs[si].value = 0;
        progSvs[si].value = withTiming(1, { duration: Math.round(dur * 1000) });
        const doneId = setTimeout(() => {
          if (alive.current) cfgSvs[si].value = { ...cfgSvs[si].value, active: false };
        }, dur * 1000 + 80);
        timers.current.push(doneId);
      }, t);
    });

    // 4. Crossfade + haptic at t=600ms
    sched(() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      plantCross.value = withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.quad) });
      plantScale.value = withSpring(1, { damping: 14, stiffness: 120, mass: 1 });
    }, 600);

    // 5. Success haptic
    sched(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 1850);

    // 6. Sparkles
    [sp0, sp1, sp2].forEach((sv, i) => {
      sched(() => {
        sv.value = withSequence(withTiming(1, { duration: 110 }), withTiming(0, { duration: 300 }));
      }, 2500 + i * 110);
    });

    // 7. Can untilts, stays
    sched(() => {
      cancelAnimation(canSway);
      canSway.value = withTiming(0,  { duration: 300 });
      canRot.value  = withTiming(0,  { duration: 500, easing: Easing.out(Easing.quad) });
      canTy.value   = withTiming(0,  { duration: 400 });
    }, 2700);

    return () => {
      alive.current = false;
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, reduced]);

  return (
    <View style={[ss.sceneContainer, style as object]} pointerEvents="none">
      {/* Plant: dry layer */}
      <Reanimated.View style={[ss.plantWrap, dryStyle]}>
        <Image
          source={require('../../../assets/images/care-plant-dry.png')}
          style={ss.plantImg}
          resizeMode="contain"
        />
      </Reanimated.View>

      {/* Plant: healthy layer */}
      <Reanimated.View style={[ss.plantWrap, healthyStyle]}>
        <Image
          source={require('../../../assets/images/care-plant.png')}
          style={ss.plantImg}
          resizeMode="contain"
        />
      </Reanimated.View>

      {/* Watering can */}
      <Reanimated.View style={[ss.canWrap, canStyle]}>
        <Image
          source={require('../../../assets/images/care-can.png')}
          style={ss.canImg}
          resizeMode="contain"
        />
      </Reanimated.View>

      {/* Water particles */}
      {!reduced && dropStyles.map((sty, i) => (
        <Reanimated.View key={i} style={[ss.waterDrop, sty]} />
      ))}

      {/* Sparkles */}
      {!reduced && SPARKLE_POS.map((pos, i) => (
        <Reanimated.View key={i} style={[ss.sparkle, sparkStyles[i], { left: pos.x, top: pos.y }]}>
          <Text style={ss.sparkleEmoji}>✨</Text>
        </Reanimated.View>
      ))}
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
  },
  plantImg: { width: PLANT_W, height: SCENE_H * 0.85 },
  canWrap: {
    position: 'absolute',
    right: 0,
    top: -20, // higher position — creates clear gap between spout and leaves
    width: CAN_W,
  },
  canImg: { width: CAN_W, height: 90 },
  waterDrop: {
    position: 'absolute',
    width: 2.5,
    borderRadius: 1.5,
    backgroundColor: 'rgba(140,200,235,0.9)',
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
