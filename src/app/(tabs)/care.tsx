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
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, {
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { Image as ExpoImage } from 'expo-image';
import { Asset } from 'expo-asset';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Droplets, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import {
  useCareSchedule,
  parseSuggestedInterval,
  nextDueDate,
  overdueDays,
  isWateredToday,
  isDueOnDate,
  wateredOnDate,
  getNextReminderDate,
  type CareTask,
} from '@/hooks/useCareSchedule';
import { usePlantCollection, type SavedPlant } from '@/hooks/usePlantCollection';
import { useLocale } from '@/hooks/useLocale';
import { resolveImageUri } from '@/utils/resolveImageUri';
import { Colors } from '@/constants/colors';
import { formatTime, getAmLabel, getPmLabel, uses12h } from '@/utils/timeFormat';
import { careNavStore } from '@/stores/careNavStore';

// Strip trailing parenthesised scientific/common name: "Lily (Lilium)" → "Lily"
function shortPlantName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name;
}

// ─── Watering Scene ──────────────────────────────────────────────────────────

// Preload local assets via expo-asset (ExpoImage.prefetch only accepts URL strings)
Asset.loadAsync([
  require('../../../assets/images/care-scene-final.png'),
  require('../../../assets/images/care-watering.webp'),
]).catch(() => {});

function WateringScene({
  sceneKey,
  reduced = false,
  style,
}: {
  sceneKey: number;
  reduced?: boolean;
  style?: object;
}) {
  // staticVisible: static PNG is on top (opacity 1); animated webp shown when false
  const [staticVisible, setStaticVisible] = useState(reduced);
  // animMounted: keep the animated layer in the tree until static is confirmed visible
  const [animMounted, setAnimMounted] = useState(!reduced);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];

    if (reduced) {
      setStaticVisible(true);
      setAnimMounted(false);
      return;
    }

    // Replay sequence: hide static first, then show animated in the same frame
    setStaticVisible(false);
    setAnimMounted(true);

    // Haptics in sync with animation
    const t1 = setTimeout(() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }, 1800);
    const t2 = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 5300);
    // At 6.4s: static PNG becomes visible (already decoded, no blank flash)
    const t3 = setTimeout(() => setStaticVisible(true), 6400);
    // 150ms later: unmount animated layer (static is confirmed visible)
    const t4 = setTimeout(() => setAnimMounted(false), 6550);

    timers.current = [t1, t2, t3, t4];

    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [sceneKey, reduced]);

  return (
    <View style={[ss.sceneBox, style as object]}>
      {/* Static final frame — always mounted at absolute fill, opacity 0 until swap */}
      <ExpoImage
        source={require('../../../assets/images/care-scene-final.png')}
        style={[ss.sceneImgFill, { opacity: staticVisible ? 1 : 0 }]}
        contentFit="contain"
        transition={0}
        cachePolicy="memory-disk"
      />
      {/* Animated webp — absolute fill, on top while playing */}
      {animMounted && (
        <ExpoImage
          key={sceneKey}
          source={require('../../../assets/images/care-watering.webp')}
          style={ss.sceneImgFill}
          contentFit="contain"
          autoplay
          transition={0}
          cachePolicy="memory-disk"
        />
      )}
    </View>
  );
}

// ─── Month Calendar ──────────────────────────────────────────────────────────

function MonthCalendar({
  tasks,
  selectedDate,
  viewMonth,
  locale,
  doneCount,
  totalCount,
  isViewingToday,
  scheduledCount,
  onSelectDate,
  onPrevMonth,
  onNextMonth,
  t,
}: {
  tasks: CareTask[];
  selectedDate: Date;
  viewMonth: Date;
  locale: string;
  doneCount: number;
  totalCount: number;
  isViewingToday: boolean;
  scheduledCount: number;
  onSelectDate: (d: Date) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  t: (k: string) => string;
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const swipe = Gesture.Pan()
    .runOnJS(true)
    .onEnd((e) => {
      if (Math.abs(e.translationX) > 60 && Math.abs(e.translationX) > Math.abs(e.translationY)) {
        if (e.translationX < 0) onNextMonth();
        else onPrevMonth();
      }
    });

  // Week starts Monday for all except English → Sunday
  const weekStartsMonday = !locale.startsWith('en');
  const DOW_OFFSET = weekStartsMonday ? 1 : 0;

  // Short weekday labels (2 chars max)
  const weekdayLabels = Array.from({ length: 7 }, (_, i) => {
    const dayIdx = (i + DOW_OFFSET) % 7;
    // Jan 7 2024 was a Sunday (index 0)
    const ref = new Date(2024, 0, 7 + dayIdx);
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(ref).slice(0, 2);
  });

  // Build grid: 6 rows × 7 cols
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const startOffset = (firstDay - DOW_OFFSET + 7) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);

  const dotColor = (d: Date): 'done' | 'green' | 'amber' | null => {
    const dc = new Date(d);
    dc.setHours(0, 0, 0, 0);
    const isPastDay = dc < today;
    const wateredAny = tasks.some((task) => wateredOnDate(task, dc));
    if (isPastDay) {
      if (wateredAny) return 'done';
      // Missed: a past day that was the (still unwatered) due date
      const missed = tasks.some((task) => {
        if (!task.enabled || isWateredToday(task)) return false;
        const due = nextDueDate(task);
        due.setHours(0, 0, 0, 0);
        return due.getTime() === dc.getTime();
      });
      return missed ? 'amber' : null;
    }
    const dueTasks = tasks.filter((task) => isDueOnDate(task, dc));
    if (dueTasks.length === 0) return wateredAny ? 'done' : null;
    if (dueTasks.every((task) => wateredOnDate(task, dc))) return 'done';
    return 'green';
  };

  const monthTitle = (() => {
    const monthStr = new Intl.DateTimeFormat(locale, { month: 'long' }).format(viewMonth);
    const yearNum = viewMonth.getFullYear();
    const capitalized = monthStr.charAt(0).toUpperCase() + monthStr.slice(1);
    return `${capitalized} ${yearNum}`;
  })();

  const selD = new Date(selectedDate);
  selD.setHours(0, 0, 0, 0);

  return (
    <GestureDetector gesture={swipe}>
      <View style={ss.calCard}>
        {/* Header row */}
        <View style={ss.calHeader}>
          <View style={ss.calHeaderLeft}>
            <Text style={ss.calScheduleLabel}>{t('care.mySchedule')}</Text>
            <Text style={ss.calMonthTitle}>{monthTitle}</Text>
          </View>
          <View style={ss.calNavRow}>
            <TouchableOpacity style={ss.calNavBtn} onPress={onPrevMonth} activeOpacity={0.7}>
              <ChevronLeft size={16} color={Colors.darkGreen} strokeWidth={2} />
            </TouchableOpacity>
            <TouchableOpacity style={ss.calNavBtn} onPress={onNextMonth} activeOpacity={0.7}>
              <ChevronRight size={16} color={Colors.darkGreen} strokeWidth={2} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Weekday row */}
        <View style={ss.calWeekRow}>
          {weekdayLabels.map((lbl, i) => (
            <Text key={i} style={ss.calWeekLabel}>{lbl}</Text>
          ))}
        </View>

        {/* Day grid — one row per week */}
        {(() => {
          const weeks: (Date | null)[][] = [];
          for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
          return weeks.map((week, wi) => (
            <View key={wi} style={ss.calWeekRowGrid}>
              {week.map((d, ci) => {
                if (!d) return <View key={ci} style={ss.calCell} />;
                const dc = new Date(d); dc.setHours(0, 0, 0, 0);
                const isToday = dc.getTime() === today.getTime();
                const isSelected = dc.getTime() === selD.getTime() && !isToday;
                const isPast = dc < today && !isToday;
                const dot = dotColor(d);
                return (
                  <TouchableOpacity
                    key={ci}
                    style={ss.calCell}
                    onPress={() => { onSelectDate(dc); Haptics.selectionAsync().catch(() => {}); }}
                    activeOpacity={0.7}
                  >
                    <View style={[ss.calDayInner, isToday && ss.calDayToday, isSelected && ss.calDaySelected]}>
                      <Text style={[
                        ss.calDayNum,
                        isToday && ss.calDayNumToday,
                        isSelected && ss.calDayNumSelected,
                        isPast && !isToday && ss.calDayNumPast,
                      ]}>
                        {d.getDate()}
                      </Text>
                    </View>
                    {dot === 'done' && <Text style={ss.calDotDone}>✓</Text>}
                    {dot === 'green' && <View style={ss.calDot} />}
                    {dot === 'amber' && <View style={[ss.calDot, ss.calDotAmber]} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          ));
        })()}

        {/* Watered summary inside card */}
        {isViewingToday && totalCount > 0 && (
          <Text style={ss.calWateredLine}>
            {t('care.wateredTodayCount')
              .replace('{done}', String(doneCount))
              .replace('{total}', String(totalCount))}
          </Text>
        )}
        {!isViewingToday && scheduledCount > 0 && (
          <Text style={ss.calWateredLine}>
            {t('care.scheduledCount').replace('{n}', String(scheduledCount))}
          </Text>
        )}
      </View>
    </GestureDetector>
  );
}

// ─── Task Detail Sheet ───────────────────────────────────────────────────────

function TaskDetailSheet({
  visible, task, plant, locale, onClose, onLongPress, t,
}: {
  visible: boolean; task: CareTask; plant: SavedPlant | undefined;
  locale: string; onClose: () => void; onLongPress: () => void;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const imageUri = plant ? resolveImageUri(plant.imageUri) : null;
  const [imgError, setImgError] = useState(false);
  const plantName = plant?.name ?? '—';
  const timesWatered = task.history.length;

  const lastWateredText = (() => {
    if (!task.lastWatered) return t('care.lastWateredNever');
    const lw = new Date(task.lastWatered); lw.setHours(0,0,0,0);
    const tod = new Date(); tod.setHours(0,0,0,0);
    const diff = Math.round((tod.getTime() - lw.getTime()) / 86400000);
    if (diff === 0) return t('care.lastWateredToday');
    if (diff === 1) return t('care.lastWateredYesterday');
    return t('care.lastWateredNDays').replace('{n}', String(diff));
  })();

  const nextDue = nextDueDate(task);
  const nextDueStr = (() => {
    const raw = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(nextDue);
    const cap = raw.charAt(0).toUpperCase() + raw.slice(1);
    return `${cap} ${t('care.atTime').replace('{time}', formatTime(task.reminderHour, task.reminderMinute, locale))}`;
  })();

  const sortedHistory = [...task.history].sort((a, b) => b.localeCompare(a));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={ss.backdrop} activeOpacity={1} onPress={onClose} />
      <View style={ss.detailSheet}>
        <View style={ss.sheetHandle} />
        <View style={ss.detailHeader}>
          {!imgError && imageUri ? (
            <Image source={{ uri: imageUri }} style={ss.detailImg} resizeMode="cover" onError={() => setImgError(true)} />
          ) : (
            <View style={[ss.detailImg, ss.plantImgPlaceholder]}>
              <Text style={{ fontSize: 24 }}>🌿</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={ss.detailName} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{shortPlantName(plantName)}</Text>
            <Text style={ss.detailSub}>{t('care.nextWatering')}: {nextDueStr}</Text>
          </View>
        </View>
        <View style={ss.cardStats}>
          <View style={ss.cardStatCol}>
            <Text style={ss.cardStatEmoji}>🔔</Text>
            <Text style={ss.cardStatVal}>{formatTime(task.reminderHour, task.reminderMinute, locale)}</Text>
            <Text style={ss.cardStatLabel}>{t('care.statReminder')}</Text>
          </View>
          <View style={ss.cardStatDivider} />
          <View style={ss.cardStatCol}>
            <Text style={ss.cardStatEmoji}>💧</Text>
            <Text style={ss.cardStatVal}>{String(timesWatered)}</Text>
            <Text style={ss.cardStatLabel}>{t('care.statTimesWatered')}</Text>
          </View>
          <View style={ss.cardStatDivider} />
          <View style={ss.cardStatCol}>
            <Text style={ss.cardStatEmoji}>📅</Text>
            <Text style={ss.cardStatVal} numberOfLines={1} adjustsFontSizeToFit>{lastWateredText}</Text>
            <Text style={ss.cardStatLabel}>{t('care.statLastWatered')}</Text>
          </View>
        </View>
        <Text style={ss.detailHistoryTitle}>{t('care.history')}</Text>
        <ScrollView style={ss.detailHistoryScroll} showsVerticalScrollIndicator={false}>
          {sortedHistory.length === 0 ? (
            <Text style={ss.detailHistoryEmpty}>{t('care.historyEmpty')}</Text>
          ) : (
            sortedHistory.map((entry, i) => {
              const d = new Date(entry);
              const dateStr = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
              const timeStr = formatTime(d.getHours(), d.getMinutes(), locale);
              return (
                <View key={i} style={ss.detailHistoryRow}>
                  <Text style={ss.detailHistoryEmoji}>💧</Text>
                  <Text style={ss.detailHistoryDate}>{dateStr}</Text>
                  <Text style={ss.detailHistoryTime}>{timeStr}</Text>
                </View>
              );
            })
          )}
        </ScrollView>
        <TouchableOpacity
          style={[ss.saveBtn, { marginTop: 12 }]}
          onPress={() => { onClose(); onLongPress(); }}
          activeOpacity={0.85}
        >
          <Text style={ss.saveBtnText}>{t('care.editReminder')}</Text>
        </TouchableOpacity>
        <View style={{ height: Platform.OS === 'ios' ? 24 : 12 }} />
      </View>
    </Modal>
  );
}

// ─── Task Card ───────────────────────────────────────────────────────────────

function TaskCard({
  task, plant, index, reducedMotion, locale, viewDate,
  onWater, onUndo, onLongPress, t, tPlural, undoActive,
}: {
  task: CareTask; plant: SavedPlant | undefined; index: number;
  reducedMotion: boolean; locale: string; viewDate: Date;
  onWater: (task: CareTask, name: string) => void;
  onUndo: () => void;
  onLongPress: (task: CareTask, plant: SavedPlant | undefined) => void;
  t: (k: string, p?: Record<string, unknown>) => string;
  tPlural: (baseKey: string, count: number) => string;
  undoActive?: boolean;
}) {
  const tod = new Date(); tod.setHours(0, 0, 0, 0);
  const vd = new Date(viewDate); vd.setHours(0, 0, 0, 0);
  const dayKind: 'today' | 'future' | 'past' =
    vd.getTime() === tod.getTime() ? 'today'
    : vd > tod ? 'future'
    : 'past';

  const watered = isWateredToday(task);
  const wateredOnViewDate = wateredOnDate(task, vd);
  const od = overdueDays(task);
  const plantName = plant?.name ?? '—';
  const imageUri = plant ? resolveImageUri(plant.imageUri) : null;
  const [imgError, setImgError] = useState(false);
  const [detailVisible, setDetailVisible] = useState(false);

  const entering = reducedMotion ? undefined : FadeInDown.delay(index * 80).duration(300);

  // Status pill — depends on day context
  let pillText = '';
  let pillBg = '';
  let pillColor = '';
  if (dayKind === 'future') {
    pillText = `📅 ${t('care.scheduledLabel')}`;
    pillBg = '#F0F7F3'; pillColor = Colors.textMuted;
  } else if (dayKind === 'past') {
    if (wateredOnViewDate) {
      const entry = task.history.find(e => {
        const prefix = `${vd.getFullYear()}-${String(vd.getMonth()+1).padStart(2,'0')}-${String(vd.getDate()).padStart(2,'0')}`;
        return e.startsWith(prefix);
      });
      const timeStr = entry ? formatTime(new Date(entry).getHours(), new Date(entry).getMinutes(), locale) : '';
      pillText = `✓ ${t('care.wateredAt').replace('{time}', timeStr)}`;
      pillBg = '#E6F4EC'; pillColor = Colors.darkGreen;
    } else {
      pillText = `⚠️ ${t('care.missedLabel')}`;
      pillBg = '#FEF3C7'; pillColor = '#B45309';
    }
  } else {
    // today
    if (watered) {
      const wateredTime = (() => {
        const prefix = `${tod.getFullYear()}-${String(tod.getMonth()+1).padStart(2,'0')}-${String(tod.getDate()).padStart(2,'0')}`;
        const entry = task.history.find(e => e.startsWith(prefix));
        if (entry) { const d = new Date(entry); return formatTime(d.getHours(), d.getMinutes(), locale); }
        return '';
      })();
      pillText = `✓ ${t('care.wateredAt').replace('{time}', wateredTime)}`;
      pillBg = '#E6F4EC'; pillColor = Colors.darkGreen;
    } else if (od > 0) {
      pillText = `⚠️ ${t(od === 1 ? 'care.overdue_one' : 'care.overdue_other').replace('{n}', String(od))}`;
      pillBg = '#FEF3C7'; pillColor = '#B45309';
    } else {
      pillText = `💧 ${t('care.dueToday')}`;
      pillBg = '#E6F4EC'; pillColor = Colors.darkGreen;
    }
  }

  // Interval text — uses CLDR plural forms via tPlural
  const intervalText = (() => {
    if (task.intervalDays === 1) return t('care.intervalDay');
    if (task.intervalDays === 7) return t('care.intervalWeek');
    return tPlural('care.everyNDays', task.intervalDays);
  })();

  // Last watered text
  const lastWateredText = (() => {
    if (!task.lastWatered) return t('care.lastWateredNever');
    const lw = new Date(task.lastWatered); lw.setHours(0,0,0,0);
    const tod = new Date(); tod.setHours(0,0,0,0);
    const diff = Math.round((tod.getTime() - lw.getTime()) / 86400000);
    if (diff === 0) return t('care.lastWateredToday');
    if (diff === 1) return t('care.lastWateredYesterday');
    return t('care.lastWateredNDays').replace('{n}', String(diff));
  })();

  const timesWatered = task.history.length;

  // This week circles
  const weekCircles = (() => {
    const tod = new Date(); tod.setHours(0,0,0,0);
    const dow = tod.getDay();
    const weekStartsMonday = !locale.startsWith('en');
    const startOffset = weekStartsMonday ? (dow === 0 ? 6 : dow - 1) : dow;
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(tod);
      d.setDate(tod.getDate() - startOffset + i);
      const prefix = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      return {
        isToday: d.getTime() === tod.getTime(),
        isFuture: d > tod,
        watered: task.history.some(e => e.startsWith(prefix)),
      };
    });
  })();

  return (
    <>
      <Reanimated.View entering={entering}>
        <TouchableOpacity
          style={ss.card}
          activeOpacity={0.97}
          onPress={() => setDetailVisible(true)}
          onLongPress={() => onLongPress(task, plant)}
          delayLongPress={350}
        >
          {/* Top row */}
          <View style={ss.cardTopRow}>
            {!imgError && imageUri ? (
              <Image source={{ uri: imageUri }} style={ss.cardImg} resizeMode="cover" onError={() => setImgError(true)} />
            ) : (
              <View style={[ss.cardImg, ss.plantImgPlaceholder]}>
                <Text style={{ fontSize: 22 }}>🌿</Text>
              </View>
            )}
            <View style={ss.cardMid}>
              <Text style={ss.cardName} numberOfLines={1}>{shortPlantName(plantName)}</Text>
              <Text style={ss.cardInterval}>{intervalText}</Text>
              <View style={[ss.cardPill, { backgroundColor: pillBg }]}>
                <Text style={[ss.cardPillText, { color: pillColor }]}>{pillText}</Text>
              </View>
            </View>
            <TouchableOpacity
              style={ss.cardMenu}
              onPress={() => onLongPress(task, plant)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={ss.cardMenuDots}>⋯</Text>
            </TouchableOpacity>
          </View>

          {/* Divider */}
          <View style={ss.cardDivider} />

          {/* Stats row */}
          <View style={ss.cardStats}>
            <View style={ss.cardStatCol}>
              <Text style={ss.cardStatEmoji}>🔔</Text>
              <Text style={ss.cardStatVal}>{formatTime(task.reminderHour, task.reminderMinute, locale)}</Text>
              <Text style={ss.cardStatLabel}>{t('care.statReminder')}</Text>
            </View>
            <View style={ss.cardStatDivider} />
            <View style={ss.cardStatCol}>
              <Text style={ss.cardStatEmoji}>💧</Text>
              <Text style={ss.cardStatVal}>{String(timesWatered)}</Text>
              <Text style={ss.cardStatLabel}>{t('care.statTimesWatered')}</Text>
            </View>
            <View style={ss.cardStatDivider} />
            <View style={ss.cardStatCol}>
              <Text style={ss.cardStatEmoji}>📅</Text>
              <Text style={ss.cardStatVal} numberOfLines={1} adjustsFontSizeToFit>{lastWateredText}</Text>
              <Text style={ss.cardStatLabel}>{t('care.statLastWatered')}</Text>
            </View>
          </View>

          {/* This week row */}
          <View style={ss.weekRow}>
            <Text style={ss.weekLabel}>{t('care.thisWeek')}</Text>
            <View style={ss.weekCircles}>
              {weekCircles.map((day, i) => (
                <View key={i} style={[
                  ss.weekCircle,
                  day.watered && ss.weekCircleWatered,
                  day.isToday && ss.weekCircleToday,
                  day.isFuture && ss.weekCircleFuture,
                ]}>
                  {day.watered && <Text style={ss.weekCircleCheck}>✓</Text>}
                </View>
              ))}
            </View>
          </View>

          {/* Action button — only for today */}
          {dayKind === 'today' && (
            <TouchableOpacity
              style={[ss.cardActionBtn, watered && ss.cardActionBtnDone]}
              activeOpacity={0.85}
              onPress={() => {
                if (watered && undoActive) { onUndo(); return; }
                if (!watered) onWater(task, plantName);
              }}
            >
              <Text style={[ss.cardActionBtnText, watered && ss.cardActionBtnTextDone]}>
                {watered ? `✓ ${t('care.doneTapUndo')}` : `💧 ${t('care.markWatered')}`}
              </Text>
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      </Reanimated.View>

      <TaskDetailSheet
        visible={detailVisible}
        task={task}
        plant={plant}
        locale={locale}
        onClose={() => setDetailVisible(false)}
        onLongPress={() => { setDetailVisible(false); onLongPress(task, plant); }}
        t={t}
      />
    </>
  );
}

// ─── Upcoming Card ───────────────────────────────────────────────────────────

function UpcomingCard({
  task,
  plant,
  locale,
  t,
  tPlural,
}: {
  task: CareTask;
  plant: SavedPlant | undefined;
  locale: string;
  t: (k: string, p?: Record<string, unknown>) => string;
  tPlural: (baseKey: string, count: number) => string;
}) {
  const due = nextDueDate(task);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  const od = overdueDays(task);
  const isOverdue = od > 0;
  const accentColor = isOverdue ? '#E8A33D' : '#3FAE7A';
  const imageUri = plant ? resolveImageUri(plant.imageUri) : null;
  const [imgError, setImgError] = useState(false);

  const shortDate = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(due);

  return (
    <View style={ss.upcomingCardNew}>
      <View style={[ss.upcomingAccent, { backgroundColor: accentColor }]} />
      {!imgError && imageUri ? (
        <Image source={{ uri: imageUri }} style={ss.upcomingCardImg} resizeMode="cover" onError={() => setImgError(true)} />
      ) : (
        <View style={[ss.upcomingCardImg, ss.plantImgPlaceholder]}>
          <Text style={{ fontSize: 16 }}>🌿</Text>
        </View>
      )}
      <View style={ss.upcomingCardMid}>
        <Text style={ss.upcomingCardName} numberOfLines={1}>{plant?.name ?? '—'}</Text>
        <Text style={ss.upcomingCardSub}>
          {t('care.watering')} · {
            task.intervalDays === 1 ? t('care.intervalDay') :
            task.intervalDays === 7 ? t('care.intervalWeek') :
            tPlural('care.everyNDays', task.intervalDays)
          }
        </Text>
      </View>
      <View style={ss.upcomingCardRight}>
        <Text style={ss.upcomingCardTime}>{formatTime(task.reminderHour, task.reminderMinute, locale)}</Text>
        <Text style={ss.upcomingCardDate}>{shortDate}</Text>
      </View>
    </View>
  );
}

// ─── Empty State ─────────────────────────────────────────────────────────────

function EmptyState({
  plants,
  reduced,
  sceneKey,
  onAdd,
  onReplay,
  t,
}: {
  plants: SavedPlant[];
  reduced: boolean;
  sceneKey: number;
  onAdd: () => void;
  onReplay: () => void;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const router = useRouter();
  return (
    <View style={ss.emptyWrap}>
      <TouchableOpacity onPress={onReplay} activeOpacity={0.9}>
        <WateringScene sceneKey={sceneKey} reduced={reduced} />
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

function UndoToast({ plantName, onUndo, bottomInset, t }: {
  plantName: string; onUndo: () => void;
  bottomInset: number;
  t: (k: string, p?: Record<string, unknown>) => string;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, []);

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] });
  // bottom = safe-area inset + tab bar height (49) + gap
  const toastBottom = bottomInset + 49 + 12;

  return (
    <Animated.View
      style={[ss.toast, { bottom: toastBottom, opacity: anim, transform: [{ translateY }] }]}
      pointerEvents="box-none"
    >
      <Text style={ss.toastText}>
        {t('care.wateredToast').replace('{plant}', plantName)}
      </Text>
      <TouchableOpacity onPress={onUndo} hitSlop={8}>
        <Text style={ss.toastUndo}>{t('care.undo')}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
}

// ─── Plant Pick Card ─────────────────────────────────────────────────────────

function PlantPickCard({
  item,
  selected,
  hasReminder,
  onPress,
}: {
  item: SavedPlant;
  selected: boolean;
  hasReminder?: boolean;
  onPress: () => void;
}) {
  const [imgError, setImgError] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const uri = resolveImageUri(item.imageUri);

  const handlePress = () => {
    Animated.spring(scale, { toValue: 1.04, useNativeDriver: true, speed: 30, bounciness: 6 }).start(() => {
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 4 }).start();
    });
    onPress();
  };

  return (
    <TouchableOpacity style={ss.plantPickTile} onPress={handlePress} activeOpacity={0.85}>
      <Animated.View style={{ transform: [{ scale }], overflow: 'visible' }}>
        {/* Image box — fixed 76x76, border always present */}
        <View style={[ss.plantPickBox, selected && ss.plantPickBoxSel]}>
          {imgError || !item.imageUri ? (
            <View style={ss.plantPickInnerPlaceholder}>
              <Text style={{ fontSize: 30 }}>🌿</Text>
            </View>
          ) : (
            <ExpoImage
              source={{ uri }}
              style={ss.plantPickInner}
              contentFit="cover"
              transition={150}
              onError={() => setImgError(true)}
            />
          )}
          {/* Has-reminder badge */}
          {hasReminder && (
            <View style={ss.plantPickBadge}>
              <Text style={ss.plantPickBadgeText}>✓</Text>
            </View>
          )}
        </View>
      </Animated.View>
      <Text
        style={ss.plantPickName}
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
      >{shortPlantName(item.name)}</Text>
    </TouchableOpacity>
  );
}

// ─── Add Reminder Sheet ──────────────────────────────────────────────────────

function AddReminderSheet({
  visible,
  plants,
  existingTasks,
  preselectedPlantId,
  onClose,
  onSave,
  onUpdate,
  locale,
  t,
  tPlural,
}: {
  visible: boolean;
  plants: SavedPlant[];
  existingTasks: CareTask[];
  preselectedPlantId?: string;
  onClose: () => void;
  onSave: (task: Omit<CareTask, 'id' | 'history' | 'notificationId'>, plantName: string) => Promise<void>;
  onUpdate: (taskId: string, updates: Partial<CareTask>, plantName: string) => Promise<void>;
  locale: string;
  t: (k: string, p?: Record<string, unknown>) => string;
  tPlural: (baseKey: string, count: number) => string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'new' | 'edit'>('new');
  const [editingTaskId, setEditingTaskId] = useState<string | undefined>();
  const [selectedPlantId, setSelectedPlantId] = useState<string | undefined>(preselectedPlantId);
  const [intervalDays, setIntervalDays] = useState(7);
  const [customDays, setCustomDays] = useState(7);
  const [isCustom, setIsCustom] = useState(false);
  const [recommendedDays, setRecommendedDays] = useState(7);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [saving, setSaving] = useState(false);
  const is12h = uses12h(locale);
  const { width: screenWidth } = useWindowDimensions();

  const PRESETS = [1, 2, 3, 4, 7, 14, 30];

  const loadInterval = (days: number) => {
    const isPreset = PRESETS.includes(days);
    if (isPreset) {
      setIntervalDays(days);
      setIsCustom(false);
    } else {
      setIntervalDays(days);
      setCustomDays(days);
      setIsCustom(true);
    }
  };

  const initForNewPlant = (plant: SavedPlant | undefined) => {
    const suggested = parseSuggestedInterval(plant?.watering ?? '');
    setRecommendedDays(suggested);
    loadInterval(suggested);
    setHour(9);
    setMinute(0);
  };

  useEffect(() => {
    if (visible) {
      setSelectedPlantId(preselectedPlantId);
      const existing = existingTasks.find((et) => et.plantId === preselectedPlantId);
      if (existing) {
        setMode('edit');
        setEditingTaskId(existing.id);
        const suggested = parseSuggestedInterval(plants.find((p) => p.id === preselectedPlantId)?.watering ?? '');
        setRecommendedDays(suggested);
        loadInterval(existing.intervalDays);
        setHour(existing.reminderHour);
        setMinute(existing.reminderMinute);
      } else {
        setMode('new');
        setEditingTaskId(undefined);
        const plant = plants.find((p) => p.id === preselectedPlantId);
        initForNewPlant(plant);
      }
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
    if (mode === 'edit' && editingTaskId) {
      await onUpdate(
        editingTaskId,
        { intervalDays, reminderHour: hour, reminderMinute: minute },
        plant.name
      );
    } else {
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
    }
    setSaving(false);
    onClose();
  };

  const stepMinute = (dir: 1 | -1) => {
    setMinute((m) => ((Math.round(m / 5) * 5) + dir * 5 + 60) % 60);
    Haptics.selectionAsync().catch(() => {});
  };
  const stepHour = (dir: 1 | -1) => {
    setHour((h) => (h + dir + 24) % 24);
    Haptics.selectionAsync().catch(() => {});
  };

  const longPressRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startRepeat = (fn: () => void) => {
    fn();
    longPressRef.current = setTimeout(() => {
      longPressRef.current = setInterval(fn, 120);
    }, 400) as unknown as ReturnType<typeof setInterval>;
  };
  const stopRepeat = () => {
    if (longPressRef.current) { clearTimeout(longPressRef.current as unknown as ReturnType<typeof setTimeout>); clearInterval(longPressRef.current); longPressRef.current = null; }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={ss.backdrop} activeOpacity={1} onPress={onClose} />
      <View style={ss.sheet}>
        <View style={ss.sheetHandle} />
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={{ paddingBottom: 8 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        <Text style={ss.sheetTitle}>
          {mode === 'edit' ? t('care.editReminderTitle') : t('care.newReminderTitle')}
        </Text>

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
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0, marginBottom: 16, marginHorizontal: -24 }}
            contentContainerStyle={{ gap: 12, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 6, alignItems: 'flex-start' }}
          >
            {plants.map((item) => {
              const existingTask = existingTasks.find((et) => et.plantId === item.id);
              return (
                <PlantPickCard
                  key={item.id}
                  item={item}
                  selected={item.id === selectedPlantId}
                  hasReminder={!!existingTask}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSelectedPlantId(item.id);
                    if (existingTask) {
                      setMode('edit');
                      setEditingTaskId(existingTask.id);
                      const suggested = parseSuggestedInterval(item.watering ?? '');
                      setRecommendedDays(suggested);
                      loadInterval(existingTask.intervalDays);
                      setHour(existingTask.reminderHour);
                      setMinute(existingTask.reminderMinute);
                    } else {
                      setMode('new');
                      setEditingTaskId(undefined);
                      initForNewPlant(item);
                    }
                  }}
                />
              );
            })}
          </ScrollView>
        )}

        {/* Interval preset chips — 2-column grid */}
        <Text style={ss.sheetSection}>{t('care.interval')}</Text>
        {(() => {
          const PRESET_KEYS: Record<number, string> = {
            1: 'care.presetDay',
            2: 'care.presetOtherDay',
            3: 'care.preset3Days',
            4: 'care.presetTwiceWeek',
            7: 'care.presetWeek',
            14: 'care.preset2Weeks',
            30: 'care.presetMonth',
          };
          const chips = [...PRESETS, -1]; // -1 = Custom
          const chipW = (screenWidth - 48 - 10) / 2; // sheet paddingH*2=48, gap=10
          const rows: number[][] = [];
          for (let i = 0; i < chips.length; i += 2) rows.push(chips.slice(i, i + 2));
          return (
            <View style={ss.presetChipsWrap}>
              {rows.map((row, ri) => (
                <View key={ri} style={ss.presetChipRow}>
                  {row.map((days) => {
                    const isCustomChip = days === -1;
                    const selected = isCustomChip ? isCustom : !isCustom && intervalDays === days;
                    return (
                      <TouchableOpacity
                        key={days}
                        style={[ss.presetChip, selected && ss.presetChipSel, { width: chipW }]}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          if (isCustomChip) {
                            setIsCustom(true);
                            setIntervalDays(customDays);
                          } else {
                            setIsCustom(false);
                            setIntervalDays(days);
                          }
                        }}
                        activeOpacity={0.75}
                      >
                        <Text
                          style={[ss.presetChipText, selected && ss.presetChipTextSel]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {isCustomChip ? t('care.presetCustom') : t(PRESET_KEYS[days])}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </View>
          );
        })()}
        {/* Custom stepper — shown when Custom chip selected */}
        {isCustom && (
          <View style={ss.stepper}>
            <TouchableOpacity
              style={ss.stepperBtn}
              onPress={() => {
                const v = Math.max(1, customDays - 1);
                setCustomDays(v);
                setIntervalDays(v);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              }}
            >
              <Text style={ss.stepperBtnText}>−</Text>
            </TouchableOpacity>
            <Text style={ss.stepperVal}>
              {customDays === 1 ? t('care.intervalDay') :
               customDays === 7 ? t('care.intervalWeek') :
               tPlural('care.everyNDays', customDays)}
            </Text>
            <TouchableOpacity
              style={ss.stepperBtn}
              onPress={() => {
                const v = Math.min(60, customDays + 1);
                setCustomDays(v);
                setIntervalDays(v);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              }}
            >
              <Text style={ss.stepperBtnText}>+</Text>
            </TouchableOpacity>
          </View>
        )}
        {/* Next watering preview */}
        {(() => {
          const previewNow = new Date();
          const todayMidnight = new Date(previewNow); todayMidnight.setHours(0, 0, 0, 0);
          const tomorrowMidnight = new Date(todayMidnight); tomorrowMidnight.setDate(tomorrowMidnight.getDate() + 1);
          const previewTask = {
            lastWatered: mode === 'edit'
              ? (existingTasks.find((et) => et.id === editingTaskId)?.lastWatered ?? null)
              : null,
            intervalDays,
            reminderHour: hour,
            reminderMinute: minute,
          };
          const nextDate = getNextReminderDate(previewTask, previewNow);
          const nextMidnight = new Date(nextDate); nextMidnight.setHours(0, 0, 0, 0);
          const timeStr = formatTime(hour, minute, locale);
          let dateLabel: string;
          if (nextMidnight.getTime() === todayMidnight.getTime()) {
            dateLabel = t('care.nextWateringToday').replace('{time}', timeStr);
          } else if (nextMidnight.getTime() === tomorrowMidnight.getTime()) {
            dateLabel = t('care.nextWateringTomorrow').replace('{time}', timeStr);
          } else {
            dateLabel = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(nextDate);
          }
          return (
            <Text style={ss.nextWateringPreview}>
              {t('care.nextWateringPreview').replace('{date}', dateLabel)}
            </Text>
          );
        })()}

        {/* Time picker */}
        <Text style={ss.sheetSection}>{t('care.time')}</Text>
        <View style={ss.timePicker}>
          {/* Hour */}
          <View style={ss.timeUnit}>
            <Pressable
              style={({ pressed }) => [ss.timeChevronBtn, pressed && ss.timeChevronPressed]}
              onPress={() => stepHour(1)}
              onLongPress={() => startRepeat(() => stepHour(1))}
              onPressOut={stopRepeat}
              hitSlop={12}
            >
              <ChevronUp size={26} color={Colors.darkGreen} strokeWidth={2.5} />
            </Pressable>
            <Text style={ss.timeVal}>
              {is12h
                ? String(hour === 0 ? 12 : hour > 12 ? hour - 12 : hour)
                : String(hour).padStart(2, '0')}
            </Text>
            <Pressable
              style={({ pressed }) => [ss.timeChevronBtn, pressed && ss.timeChevronPressed]}
              onPress={() => stepHour(-1)}
              onLongPress={() => startRepeat(() => stepHour(-1))}
              onPressOut={stopRepeat}
              hitSlop={12}
            >
              <ChevronDown size={26} color={Colors.darkGreen} strokeWidth={2.5} />
            </Pressable>
          </View>
          {/* Colon centered on the number row (52 + 8 gap above the number) */}
          <View style={ss.timeSepWrap}>
            <Text style={ss.timeSep}>:</Text>
          </View>
          {/* Minute */}
          <View style={ss.timeUnit}>
            <Pressable
              style={({ pressed }) => [ss.timeChevronBtn, pressed && ss.timeChevronPressed]}
              onPress={() => stepMinute(1)}
              onLongPress={() => startRepeat(() => stepMinute(1))}
              onPressOut={stopRepeat}
              hitSlop={12}
            >
              <ChevronUp size={26} color={Colors.darkGreen} strokeWidth={2.5} />
            </Pressable>
            <Text style={ss.timeVal}>{String(minute).padStart(2, '0')}</Text>
            <Pressable
              style={({ pressed }) => [ss.timeChevronBtn, pressed && ss.timeChevronPressed]}
              onPress={() => stepMinute(-1)}
              onLongPress={() => startRepeat(() => stepMinute(-1))}
              onPressOut={stopRepeat}
              hitSlop={12}
            >
              <ChevronDown size={26} color={Colors.darkGreen} strokeWidth={2.5} />
            </Pressable>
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

        </ScrollView>

        {/* Save — pinned under the scrollable content */}
        <TouchableOpacity
          style={[ss.saveBtn, { marginTop: 12 }, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.85}
        >
          <Text style={ss.saveBtnText}>
            {mode === 'edit' ? t('care.saveChanges') : t('common.save')}
          </Text>
        </TouchableOpacity>

        <View style={{ height: Platform.OS === 'ios' ? 24 : 8 }} />
      </View>
    </Modal>
  );
}

// ─── Main Screen ─────────────────────────────────────────────────────────────

export default function CareScreen() {
  const { t, tPlural, locale } = useLocale();
  // Sub-components expect the looser (k: string) => string signature; cast once here
  const tStr = t as (k: string, p?: Record<string, unknown>) => string;
  const {
    tasks,
    loading,
    addTask,
    updateTask,
    markWatered,
    revertWatered,
    deleteTask,
    toggleEnabled,
    requestPermission,
  } = useCareSchedule(locale);
  const { plants } = usePlantCollection();
  const { openFor } = useLocalSearchParams<{ openFor?: string }>();
  const insets = useSafeAreaInsets();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [sceneKey, setSceneKey] = useState(0);
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [sheetVisible, setSheetVisible] = useState(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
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
    setSceneKey((k) => k + 1);
    const pendingDate = careNavStore.consume();
    if (pendingDate) {
      const d = new Date(pendingDate);
      if (!isNaN(d.getTime())) {
        d.setHours(0, 0, 0, 0);
        setSelectedDate(d);
        setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
      }
    }
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
      setUndoToast(null);
    };
  }, []));

  // Dismiss toast immediately whenever the viewed day changes
  useEffect(() => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoToast(null);
  }, [selectedDate]);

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

  // Safety net: ignore tasks whose plant was deleted
  const validPlantIds = new Set(plants.map((p) => p.id));
  const validTasks = tasks.filter((t) => validPlantIds.has(t.plantId));

  const selD = new Date(selectedDate);
  selD.setHours(0, 0, 0, 0);
  const isViewingToday = selD.getTime() === today.getTime();

  const todayTasks = (() => {
    if (isViewingToday) {
      // Due today or overdue, plus anything already watered today (stays visible as "done")
      return validTasks.filter((task) => {
        if (isWateredToday(task)) return true;
        if (!task.enabled) return false;
        const due = nextDueDate(task);
        due.setHours(0, 0, 0, 0);
        return due <= today;
      });
    }
    // Other days: everything scheduled on that day (recurring) or watered that day
    return validTasks.filter((task) => isDueOnDate(task, selD) || wateredOnDate(task, selD));
  })();

  const future30 = new Date(today);
  future30.setDate(future30.getDate() + 31);
  const upcomingTasks = isViewingToday
    ? validTasks.filter((task) => {
        const due = nextDueDate(task);
        due.setHours(0, 0, 0, 0);
        return due > today && due < future30;
      })
    : [];
  const visibleUpcoming = showAllUpcoming ? upcomingTasks : upcomingTasks.slice(0, 3);

  // doneCount: watered today AND in today's task list (so X can never exceed Y)
  const doneCount = todayTasks.filter((tk) => isWateredToday(tk)).length;
  const totalCount = todayTasks.length;
  const allDoneToday = totalCount > 0 && doneCount >= totalCount;
  // For non-today days: how many tasks are scheduled on the selected date
  const scheduledOnSelected = isViewingToday
    ? 0
    : validTasks.filter((tk) => isDueOnDate(tk, selD)).length;

  // Sort: not-yet-watered first, watered to bottom
  const sortedTodayTasks = [...todayTasks].sort(
    (a, b) => (isWateredToday(a) ? 1 : 0) - (isWateredToday(b) ? 1 : 0)
  );

  const rawDate = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(selectedDate);
  // Capitalize only the first letter — avoids all-caps months in Russian etc.
  const headerDate = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);

  const tomorrowD = new Date(today);
  tomorrowD.setDate(tomorrowD.getDate() + 1);
  const isViewingTomorrow = selD.getTime() === tomorrowD.getTime();

  const sectionTitle = isViewingToday
    ? t('care.todaySection')
    : isViewingTomorrow
      ? t('care.tomorrow')
      : headerDate;

  const handlePrevMonth = () =>
    setViewMonth((vm) => new Date(vm.getFullYear(), vm.getMonth() - 1, 1));
  const handleNextMonth = () =>
    setViewMonth((vm) => new Date(vm.getFullYear(), vm.getMonth() + 1, 1));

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

        {/* Month calendar */}
        {validTasks.length > 0 && (
          <MonthCalendar
            tasks={validTasks}
            selectedDate={selectedDate}
            viewMonth={viewMonth}
            locale={locale}
            doneCount={doneCount}
            totalCount={totalCount}
            isViewingToday={isViewingToday}
            scheduledCount={scheduledOnSelected}
            onSelectDate={(d) => {
              setSelectedDate(d);
              if (undoTimer.current) clearTimeout(undoTimer.current);
              setUndoToast(null);
            }}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            t={tStr}
          />
        )}

        {/* All-done celebration — only when viewing today and all tasks watered */}
        {allDoneToday && isViewingToday && sortedTodayTasks.length > 0 && (
          <>
            <WateringScene sceneKey={sceneKey} reduced={reducedMotion} style={ss.celebrationScene} />
            <Text style={ss.celebrationText}>{t('care.allHappy')}</Text>
          </>
        )}

        {/* Today / selected day section */}
        {sortedTodayTasks.length > 0 && (
          <View style={ss.section}>
            <Text style={ss.sectionTitle}>{sectionTitle}</Text>
            {sortedTodayTasks.map((task, i) => (
              <TaskCard
                key={task.id}
                task={task}
                plant={getPlant(task.plantId)}
                index={i}
                reducedMotion={reducedMotion}
                locale={locale}
                viewDate={selectedDate}
                onWater={handleWater}
                onUndo={handleUndo}
                onLongPress={handleLongPress}
                undoActive={!!undoToast && undoToast.taskId === task.id}
                t={tStr}
                tPlural={tPlural}
              />
            ))}
          </View>
        )}

        {/* Selected day with nothing scheduled */}
        {validTasks.length > 0 && sortedTodayTasks.length === 0 && (
          <View style={ss.section}>
            <Text style={ss.sectionTitle}>{sectionTitle}</Text>
            <View style={ss.noTasksDay}>
              <Text style={ss.noTasksDayEmoji}>🌿</Text>
              <Text style={ss.noTasksDayText}>{t('care.nothingThisDay')}</Text>
            </View>
          </View>
        )}

        {/* Upcoming section */}
        {isViewingToday && upcomingTasks.length > 0 && (
          <View style={ss.section}>
            <View style={ss.upcomingSectionHeader}>
              <Text style={ss.sectionTitle}>{t('care.upcomingSection')}</Text>
              {upcomingTasks.length > 3 && !showAllUpcoming && (
                <TouchableOpacity onPress={() => setShowAllUpcoming(true)} activeOpacity={0.7}>
                  <Text style={ss.viewAllText}>{t('care.viewAll')}</Text>
                </TouchableOpacity>
              )}
            </View>
            {visibleUpcoming.map((task) => (
              <UpcomingCard key={task.id} task={task} plant={getPlant(task.plantId)} locale={locale} t={tStr} tPlural={tPlural} />
            ))}
          </View>
        )}

        {/* Empty state */}
        {validTasks.length === 0 && !loading && (
          <EmptyState
            plants={plants}
            reduced={reducedMotion}
            sceneKey={sceneKey}
            onAdd={() => openAddSheet()}
            onReplay={() => setSceneKey((k) => k + 1)}
            t={tStr}
          />
        )}

        {/* Extra padding so last card is never hidden under the toast overlay */}
        <View style={{ height: undoToast ? 164 : 88 }} />
      </ScrollView>

      {/* FAB */}
      <TouchableOpacity style={ss.fab} onPress={() => openAddSheet()} activeOpacity={0.85}>
        <Plus size={24} color={Colors.white} strokeWidth={2.5} />
      </TouchableOpacity>

      {/* Undo Toast */}
      {undoToast && (
        <UndoToast
          plantName={undoToast.plantName}
          onUndo={handleUndo}
          bottomInset={insets.bottom}
          t={tStr}
        />
      )}

      {/* Add Reminder Sheet */}
      <AddReminderSheet
        visible={sheetVisible}
        plants={plants}
        existingTasks={validTasks}
        preselectedPlantId={preselectedPlantId}
        onClose={() => setSheetVisible(false)}
        onSave={async (taskData, plantName) => {
          await requestPermission();
          await addTask(taskData, plantName);
        }}
        onUpdate={async (taskId, updates, plantName) => {
          await updateTask(taskId, updates, plantName);
        }}
        locale={locale}
        t={tStr}
        tPlural={tPlural}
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
  },

  // Month calendar card
  calCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    backgroundColor: Colors.white,
    borderRadius: 24,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  calHeaderLeft: { flex: 1 },
  calScheduleLabel: {
    fontSize: 13,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
    marginBottom: 2,
  },
  calMonthTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    letterSpacing: -0.3,
  },
  calNavRow: { flexDirection: 'row', gap: 8 },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: '#E6ECE8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calWeekRow: { flexDirection: 'row', marginTop: 14, marginBottom: 6 },
  calWeekRowGrid: { flexDirection: 'row' },
  calWeekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    color: Colors.textMuted,
    fontFamily: 'Inter_600SemiBold',
    letterSpacing: 0.3,
  },
  calCell: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 2,
  },
  calDayInner: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calDayToday: { backgroundColor: Colors.darkGreen },
  calDaySelected: { backgroundColor: '#E3EEE7' },
  calDayNum: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    fontFamily: 'Inter_600SemiBold',
  },
  calDayNumToday: { color: Colors.white, fontWeight: '800', fontFamily: 'Inter_700Bold' },
  calDayNumSelected: { color: Colors.darkGreen, fontWeight: '800', fontFamily: 'Inter_700Bold' },
  calDayNumPast: { color: Colors.textMuted },
  calDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#3FAE7A',
    marginTop: 3,
  },
  calDotAmber: { backgroundColor: '#E8A33D' },
  calDotDone: {
    fontSize: 9,
    color: Colors.primaryGreen,
    fontFamily: 'Inter_600SemiBold',
    marginTop: 1,
    lineHeight: 10,
  },

  // Progress summary inside calendar card
  calWateredLine: {
    fontSize: 13,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginTop: 10,
  },
  celebrationScene: {
    width: 240,
    height: 208,
    alignSelf: 'center',
    marginTop: 16,
    position: 'relative',
    overflow: 'hidden',
  },
  celebrationText: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.darkGreen,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 20,
  },

  // Section
  section: { marginHorizontal: 16, marginBottom: 16 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    marginBottom: 10,
  },

  // Task card — new design
  card: {
    backgroundColor: Colors.white,
    borderRadius: 22,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  cardImg: { width: 56, height: 56, borderRadius: 14 },
  plantImgPlaceholder: {
    backgroundColor: Colors.mintMid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardMid: { flex: 1, gap: 3 },
  cardName: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold' },
  cardInterval: { fontSize: 13, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },
  cardPill: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4, marginTop: 4 },
  cardPillText: { fontSize: 12, fontWeight: '600', fontFamily: 'Inter_600SemiBold' },
  cardMenu: { padding: 4 },
  cardMenuDots: { fontSize: 20, color: Colors.textMuted, lineHeight: 22 },
  cardDivider: { height: 1, backgroundColor: '#EEF2EF', marginBottom: 12 },
  cardStats: { flexDirection: 'row', marginBottom: 12 },
  cardStatCol: { flex: 1, alignItems: 'center', gap: 2 },
  cardStatEmoji: { fontSize: 18, lineHeight: 22 },
  cardStatVal: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold', textAlign: 'center' },
  cardStatLabel: { fontSize: 11, color: Colors.textMuted, fontFamily: 'Inter_400Regular', textAlign: 'center' },
  cardStatDivider: { width: 1, backgroundColor: '#EEF2EF' },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  weekLabel: { fontSize: 12, color: Colors.textMuted, fontFamily: 'Inter_400Regular', minWidth: 56 },
  weekCircles: { flexDirection: 'row', gap: 6, flex: 1, justifyContent: 'flex-end' },
  weekCircle: {
    width: 14, height: 14, borderRadius: 7,
    borderWidth: 1.5, borderColor: '#D0DAD4',
    alignItems: 'center', justifyContent: 'center',
  },
  weekCircleWatered: { backgroundColor: '#8CCBEB', borderColor: '#8CCBEB' },
  weekCircleToday: { borderColor: Colors.darkGreen, borderWidth: 2 },
  weekCircleFuture: { opacity: 0.4 },
  weekCircleCheck: { fontSize: 8, color: Colors.white, lineHeight: 10 },
  cardActionBtn: {
    height: 50, borderRadius: 14,
    backgroundColor: Colors.darkGreen,
    alignItems: 'center', justifyContent: 'center',
  },
  cardActionBtnDone: { backgroundColor: '#E6F4EC' },
  cardActionBtnText: { fontSize: 16, fontWeight: '700', color: Colors.white, fontFamily: 'Inter_700Bold' },
  cardActionBtnTextDone: { color: Colors.darkGreen },

  // Legacy kept for reference only
  cardLeft: {},
  cardSub: { fontSize: 12, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },
  chip: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginTop: 2 },
  chipText: { fontSize: 12, fontWeight: '600', fontFamily: 'Inter_600SemiBold' },
  plantImg: { width: 48, height: 48, borderRadius: 14 },
  waterBtn: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: Colors.darkGreen,
    alignItems: 'center', justifyContent: 'center',
  },
  waterBtnDone: { backgroundColor: Colors.mintMid, borderWidth: 1.5, borderColor: Colors.primaryGreen },

  // Detail sheet
  detailSheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingTop: 12,
    maxHeight: '85%',
  },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 },
  detailImg: { width: 64, height: 64, borderRadius: 16 },
  detailName: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary, fontFamily: 'Inter_700Bold', marginBottom: 2 },
  detailSub: { fontSize: 13, color: Colors.textMuted, fontFamily: 'Inter_400Regular', flexShrink: 1 },
  detailHistoryTitle: {
    fontSize: 15, fontWeight: '700', color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold', marginTop: 16, marginBottom: 8,
  },
  detailHistoryScroll: { maxHeight: 200 },
  detailHistoryEmpty: { fontSize: 13, color: Colors.textMuted, fontFamily: 'Inter_400Regular', textAlign: 'center', paddingVertical: 12 },
  detailHistoryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EEF2EF' },
  detailHistoryEmoji: { fontSize: 14 },
  detailHistoryDate: { flex: 1, fontSize: 13, color: Colors.textPrimary, fontFamily: 'Inter_400Regular' },
  detailHistoryTime: { fontSize: 13, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },

  // Upcoming section header
  upcomingSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  viewAllText: { fontSize: 14, fontWeight: '600', color: Colors.darkGreen, fontFamily: 'Inter_600SemiBold' },

  // Upcoming card (new design)
  upcomingCardNew: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
  },
  upcomingAccent: {
    width: 3,
    alignSelf: 'stretch',
    borderTopLeftRadius: 16,
    borderBottomLeftRadius: 16,
  },
  upcomingCardImg: { width: 44, height: 44, borderRadius: 12, margin: 12 },
  upcomingCardMid: { flex: 1, paddingVertical: 12, gap: 2 },
  upcomingCardName: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary, fontFamily: 'Inter_600SemiBold' },
  upcomingCardSub: { fontSize: 12, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },
  upcomingCardRight: { paddingRight: 14, alignItems: 'flex-end', gap: 2 },
  upcomingCardTime: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, fontFamily: 'Inter_700Bold' },
  upcomingCardDate: { fontSize: 12, color: Colors.textMuted, fontFamily: 'Inter_400Regular' },

  // Legacy (kept for divider ref if needed)
  upcomingImg: { width: 36, height: 36, borderRadius: 10 },
  upcomingName: {
    flex: 1,
    fontSize: 14,
    color: Colors.textSecondary,
    fontFamily: 'Inter_600SemiBold',
  },
  upcomingDue: { fontSize: 13, color: Colors.textMuted, fontFamily: 'Inter_400Regular', paddingRight: 8 },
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

  // Toast — overlay above tab bar (bottom set dynamically in component)
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: Colors.white,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 10,
    zIndex: 100,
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
    maxHeight: '90%',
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

  // Empty selected day
  noTasksDay: {
    backgroundColor: Colors.white,
    borderRadius: 20,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 6,
  },
  noTasksDayEmoji: { fontSize: 28 },
  noTasksDayText: { fontSize: 15, color: Colors.textMuted, fontFamily: 'Inter_400Regular', textAlign: 'center' },

  // Plant picker
  plantPickTile: {
    width: 92,
    alignItems: 'center',
    overflow: 'visible',
  },
  plantPickBox: {
    width: 76,
    height: 76,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: 'transparent',
    overflow: 'visible',
  },
  plantPickBoxSel: { borderColor: '#1F4434' },
  plantPickInner: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 3,
    bottom: 3,
    borderRadius: 16,
    overflow: 'hidden',
  } as any,
  plantPickInnerPlaceholder: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 3,
    bottom: 3,
    borderRadius: 16,
    backgroundColor: '#DDEFE3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  plantPickBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.mintMid,
    borderWidth: 2,
    borderColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plantPickBadgeText: { fontSize: 12, color: Colors.darkGreen, fontWeight: '700' },
  plantPickName: {
    marginTop: 6,
    fontSize: 12,
    color: Colors.textSecondary,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
    width: 92,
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

  // Preset chips
  presetChipsWrap: {
    gap: 10,
    marginBottom: 4,
  },
  presetChipRow: {
    flexDirection: 'row',
    gap: 10,
  },
  presetChip: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE6E0',
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  presetChipSel: {
    backgroundColor: Colors.darkGreen,
    borderColor: Colors.darkGreen,
  },
  presetChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.darkGreen,
    fontFamily: 'Inter_600SemiBold',
  },
  presetChipTextSel: {
    color: Colors.white,
  },
  nextWateringPreview: {
    fontSize: 13,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
    marginTop: 10,
    marginBottom: 16,
  },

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
    marginBottom: 24,
  },
  timeUnit: { alignItems: 'center', gap: 8 },
  timeChevronBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#E3EEE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeChevronPressed: {
    backgroundColor: '#C8DDD0',
    transform: [{ scale: 0.92 }],
  },
  timeVal: {
    fontSize: 44,
    lineHeight: 52,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    width: 84,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  } as any,
  timeSepWrap: {
    height: 52,
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  timeSep: {
    fontSize: 44,
    lineHeight: 52,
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
  sceneBox: {
    width: 300,
    height: 260,
    alignSelf: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  sceneImgFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },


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
