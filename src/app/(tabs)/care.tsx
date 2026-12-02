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
  Easing,
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { Droplets, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';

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

// ─── Watering Scene constants ────────────────────────────────────────────────

const SCENE_W = 260;
const SCENE_H = 240;
const CAN_W = 130;
const PLANT_W = 170;
// Spout tip in scene coordinates — tune these to match the asset visually
const SPOUT_X = 139;
const SPOUT_Y = 58;
const LEAVES_Y = 168;
const DROP_FALL = LEAVES_Y - SPOUT_Y; // ≈110

const DROP_CONFIGS = [
  { xDrift: -8,  delay: 0 },
  { xDrift: -14, delay: 140 },
  { xDrift: -6,  delay: 270 },
  { xDrift: -11, delay: 400 },
  { xDrift: -16, delay: 520 },
  { xDrift: -9,  delay: 640 },
  { xDrift: -13, delay: 760 },
  { xDrift: -7,  delay: 870 },
  { xDrift: -10, delay: 970 },
] as const;

const SPARKLE_POS = [
  { x: 82,  y: 100 },
  { x: 115, y: 88 },
  { x: 100, y: 118 },
] as const;

// ─── Watering Scene ──────────────────────────────────────────────────────────

function WateringScene({
  loop = true,
  reduced = false,
  style,
}: {
  loop?: boolean;
  reduced?: boolean;
  style?: object;
}) {
  const canTx  = useSharedValue(loop ? 20 : 10);
  const canRot = useSharedValue(reduced ? -12 : 0);
  const plantSY = useSharedValue(1);

  // 9 drops — each has opacity (op) + translateY (ty) + translateX (tx)
  const d0op = useSharedValue(0); const d0ty = useSharedValue(0); const d0tx = useSharedValue(0);
  const d1op = useSharedValue(0); const d1ty = useSharedValue(0); const d1tx = useSharedValue(0);
  const d2op = useSharedValue(0); const d2ty = useSharedValue(0); const d2tx = useSharedValue(0);
  const d3op = useSharedValue(0); const d3ty = useSharedValue(0); const d3tx = useSharedValue(0);
  const d4op = useSharedValue(0); const d4ty = useSharedValue(0); const d4tx = useSharedValue(0);
  const d5op = useSharedValue(0); const d5ty = useSharedValue(0); const d5tx = useSharedValue(0);
  const d6op = useSharedValue(0); const d6ty = useSharedValue(0); const d6tx = useSharedValue(0);
  const d7op = useSharedValue(0); const d7ty = useSharedValue(0); const d7tx = useSharedValue(0);
  const d8op = useSharedValue(0); const d8ty = useSharedValue(0); const d8tx = useSharedValue(0);

  const dropSvs = [
    { op: d0op, ty: d0ty, tx: d0tx },
    { op: d1op, ty: d1ty, tx: d1tx },
    { op: d2op, ty: d2ty, tx: d2tx },
    { op: d3op, ty: d3ty, tx: d3tx },
    { op: d4op, ty: d4ty, tx: d4tx },
    { op: d5op, ty: d5ty, tx: d5tx },
    { op: d6op, ty: d6ty, tx: d6tx },
    { op: d7op, ty: d7ty, tx: d7tx },
    { op: d8op, ty: d8ty, tx: d8tx },
  ];

  // 3 sparkles — opacity only
  const sp0 = useSharedValue(0);
  const sp1 = useSharedValue(0);
  const sp2 = useSharedValue(0);
  const sparkSvs = [sp0, sp1, sp2];

  // Animated styles
  const canStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: canTx.value },
      { translateX: 55 },
      { rotate: `${canRot.value}deg` },
      { translateX: -55 },
    ],
  }));
  const plantStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: plantSY.value }] }));

  const d0s = useAnimatedStyle(() => ({ opacity: d0op.value, transform: [{ translateY: d0ty.value }, { translateX: d0tx.value }] }));
  const d1s = useAnimatedStyle(() => ({ opacity: d1op.value, transform: [{ translateY: d1ty.value }, { translateX: d1tx.value }] }));
  const d2s = useAnimatedStyle(() => ({ opacity: d2op.value, transform: [{ translateY: d2ty.value }, { translateX: d2tx.value }] }));
  const d3s = useAnimatedStyle(() => ({ opacity: d3op.value, transform: [{ translateY: d3ty.value }, { translateX: d3tx.value }] }));
  const d4s = useAnimatedStyle(() => ({ opacity: d4op.value, transform: [{ translateY: d4ty.value }, { translateX: d4tx.value }] }));
  const d5s = useAnimatedStyle(() => ({ opacity: d5op.value, transform: [{ translateY: d5ty.value }, { translateX: d5tx.value }] }));
  const d6s = useAnimatedStyle(() => ({ opacity: d6op.value, transform: [{ translateY: d6ty.value }, { translateX: d6tx.value }] }));
  const d7s = useAnimatedStyle(() => ({ opacity: d7op.value, transform: [{ translateY: d7ty.value }, { translateX: d7tx.value }] }));
  const d8s = useAnimatedStyle(() => ({ opacity: d8op.value, transform: [{ translateY: d8ty.value }, { translateX: d8tx.value }] }));
  const dropStyles = [d0s, d1s, d2s, d3s, d4s, d5s, d6s, d7s, d8s];

  const sp0s = useAnimatedStyle(() => ({ opacity: sp0.value }));
  const sp1s = useAnimatedStyle(() => ({ opacity: sp1.value }));
  const sp2s = useAnimatedStyle(() => ({ opacity: sp2.value }));
  const sparkStyles = [sp0s, sp1s, sp2s];

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const alive  = useRef(true);

  useEffect(() => {
    alive.current = true;
    if (reduced) { canRot.value = -12; return; }

    const T = loop ? 1 : 0.55; // celebration runs at 0.55× speed

    const sched = (fn: () => void, ms: number) => {
      const id = setTimeout(() => { if (alive.current) fn(); }, ms);
      timers.current.push(id);
    };

    const runCycle = () => {
      // Reset drops & sparkles
      dropSvs.forEach(({ op, ty, tx }) => { op.value = 0; ty.value = 0; tx.value = 0; });
      sparkSvs.forEach((sv) => { sv.value = 0; });
      canTx.value = loop ? 20 : 10;

      // 1. Approach
      canTx.value = withTiming(0, { duration: Math.round(400 * T), easing: Easing.out(Easing.quad) });

      // 2. Tilt
      sched(() => {
        canRot.value = withTiming(-22, { duration: Math.round(500 * T), easing: Easing.out(Easing.cubic) });
      }, Math.round(400 * T));

      // 3. Drops (staggered while tilted)
      DROP_CONFIGS.forEach(({ delay, xDrift }, i) => {
        const dur = Math.round(400 * T);
        sched(() => {
          const sv = dropSvs[i];
          sv.op.value = withSequence(
            withTiming(0.9, { duration: Math.round(90 * T) }),
            withTiming(0, { duration: Math.round(310 * T) }),
          );
          sv.ty.value = withTiming(DROP_FALL, { duration: dur, easing: Easing.in(Easing.quad) });
          sv.tx.value = withTiming(xDrift, { duration: dur });
        }, Math.round((720 + delay) * T));
      });

      // 4. Plant bounce + sparkles on first drop landing
      sched(() => {
        plantSY.value = withSequence(
          withTiming(1.03, { duration: 160 }),
          withSpring(1, { damping: 10, stiffness: 180 }),
        );
        sparkSvs.forEach((sv, i) => {
          sched(() => {
            sv.value = withSequence(withTiming(1, { duration: 110 }), withTiming(0, { duration: 300 }));
          }, i * 100);
        });
      }, Math.round(2050 * T));

      // 5. Untilt
      sched(() => {
        canRot.value = withTiming(0, { duration: Math.round(400 * T) });
      }, Math.round(2200 * T));

      // 6. Loop or done
      if (loop) {
        sched(runCycle, Math.round(3800 * T));
      }
    };

    sched(runCycle, loop ? 300 : 0);

    return () => {
      alive.current = false;
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, loop]);

  return (
    <View style={[ss.sceneContainer, style as object]} pointerEvents="none">
      {/* Soft ellipse shadows under pot */}
      <View style={ss.shadowEllipse1} />
      <View style={ss.shadowEllipse2} />

      {/* Plant */}
      <Reanimated.View style={[ss.plantWrap, plantStyle]}>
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

      {/* Water drops */}
      {!reduced && DROP_CONFIGS.map((_, i) => (
        <Reanimated.View
          key={i}
          style={[ss.waterDrop, dropStyles[i], { left: SPOUT_X, top: SPOUT_Y }]}
        />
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
          <WateringScene loop={false} reduced={reduced} />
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
  onAdd,
  t,
}: {
  plants: SavedPlant[];
  reduced: boolean;
  onAdd: () => void;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const router = useRouter();
  return (
    <View style={ss.emptyWrap}>
      <WateringScene loop reduced={reduced} />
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
          <EmptyState plants={plants} reduced={reducedMotion} onAdd={() => openAddSheet()} t={t} />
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
    top: 10,
    width: CAN_W,
  },
  canImg: { width: CAN_W, height: 90 },
  waterDrop: {
    position: 'absolute',
    width: 5,
    height: 8,
    borderRadius: 3,
    backgroundColor: '#7EC8E3',
  },
  sparkle: { position: 'absolute' },
  sparkleEmoji: { fontSize: 14 },
  shadowEllipse1: {
    position: 'absolute',
    bottom: 4,
    left: (SCENE_W - PLANT_W) / 2 + 20,
    width: PLANT_W - 40,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  shadowEllipse2: {
    position: 'absolute',
    bottom: 9,
    left: (SCENE_W - PLANT_W) / 2 + 38,
    width: PLANT_W - 76,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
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
