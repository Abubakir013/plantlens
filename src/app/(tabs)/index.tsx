import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { Image as ExpoImage } from 'expo-image';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { Bell, Globe, Leaf, Settings, User, Zap } from 'lucide-react-native';

import { FloralDivider } from '@/components/FloralDivider';
import { HeaderIconButton } from '@/components/HeaderIconButton';
import { GreenButton } from '@/components/GreenButton';
import { PlantCard } from '@/components/PlantCard';
import { Colors } from '@/constants/colors';
import { usePlantCollection } from '@/hooks/usePlantCollection';
import { useCareSchedule, getNextReminderDate, type CareTask } from '@/hooks/useCareSchedule';
import { useLocale } from '@/hooks/useLocale';
import { pendingImageStore } from '@/stores/pendingImageStore';
import { careNavStore } from '@/stores/careNavStore';
import { resolveImageUri } from '@/utils/resolveImageUri';
import { formatTime } from '@/utils/timeFormat';

function PlantLensLogo() {
  return (
    <Svg width={32} height={32} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={16} fill="#1B4332" />
      <Path
        d="M16 7 C13 9 9 13 9 17 C9 21 12 24 16 25 C16 23 14 19 15 16 C17 20 20 23 23 23 C26 21 27 18 27 15 C27 12 23 9 16 7Z"
        fill="white"
        opacity={0.88}
      />
    </Svg>
  );
}

function shortPlantName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name;
}

export default function HomeScreen() {
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const heroFade = useRef(new Animated.Value(0)).current;
  const heroScale = useRef(new Animated.Value(0.93)).current;
  const { plants } = usePlantCollection();
  const { tasks } = useCareSchedule();
  const { t, locale } = useLocale();
  const insets = useSafeAreaInsets();
  const recentPlants = plants.slice(0, 3);

  // ── Notification panel ──
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifSlide = useRef(new Animated.Value(-400)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const [presentedNotifs, setPresentedNotifs] = useState<Notifications.Notification[]>([]);

  const openNotif = () => {
    setIsNotifOpen(true);
    Notifications.getPresentedNotificationsAsync()
      .then((notifs) => setPresentedNotifs(notifs.filter((n) => n.request.content.data?.screen === 'care')))
      .catch(() => {});
    Animated.parallel([
      Animated.spring(notifSlide, {
        toValue: 0,
        tension: 65,
        friction: 13,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const closeNotif = () => {
    Animated.parallel([
      Animated.timing(notifSlide, {
        toValue: -400,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start(() => setIsNotifOpen(false));
  };

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.18, duration: 2200, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 2200, useNativeDriver: true }),
      ]),
    ).start();
    Animated.parallel([
      Animated.timing(heroFade, { toValue: 1, duration: 900, useNativeDriver: true }),
      Animated.spring(heroScale, { toValue: 1, tension: 48, friction: 11, useNativeDriver: true }),
    ]).start();
  }, []);

  const handleUploadPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.9,
      base64: false,
    });

    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];

    const MAX_API_EDGE = 1568;
    const longest = Math.max(asset.width, asset.height);
    const resized = await ImageManipulator.manipulateAsync(
      asset.uri,
      longest > MAX_API_EDGE
        ? [asset.width >= asset.height ? { resize: { width: MAX_API_EDGE } } : { resize: { height: MAX_API_EDGE } }]
        : [],
      { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG, base64: true }
    );
    if (!resized.base64) return;

    pendingImageStore.set(asset.uri, resized.base64);
    router.push('/identify');
  };

  // Build upcoming list: one entry per task, sorted by next reminder date
  const validPlantIds = useMemo(() => new Set(plants.map((p) => p.id)), [plants]);

  const upcomingItems = useMemo(() => {
    const now = new Date();
    return tasks
      .filter((task) => task.enabled && validPlantIds.has(task.plantId))
      .map((task) => {
        const plant = plants.find((p) => p.id === task.plantId);
        const nextDate = getNextReminderDate(task, now);
        return { task, plant, nextDate };
      })
      .sort((a, b) => a.nextDate.getTime() - b.nextDate.getTime())
      .slice(0, 7);
  }, [tasks, plants, validPlantIds]);

  // Format "today at HH:MM" / "tomorrow at HH:MM" / "Weekday HH:MM"
  const formatUpcomingDate = (nextDate: Date): string => {
    const now = new Date();
    const todayMidnight = new Date(now); todayMidnight.setHours(0, 0, 0, 0);
    const tomorrowMidnight = new Date(todayMidnight); tomorrowMidnight.setDate(tomorrowMidnight.getDate() + 1);
    const nextMidnight = new Date(nextDate); nextMidnight.setHours(0, 0, 0, 0);
    const timeStr = formatTime(nextDate.getHours(), nextDate.getMinutes(), locale);
    if (nextMidnight.getTime() === todayMidnight.getTime()) {
      return (t as (k: string) => string)('care.nextWateringToday').replace('{time}', timeStr);
    }
    if (nextMidnight.getTime() === tomorrowMidnight.getTime()) {
      return (t as (k: string) => string)('care.nextWateringTomorrow').replace('{time}', timeStr);
    }
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(nextDate);
    return `${weekday} ${timeStr}`;
  };

  // Format "recent" notification date
  const formatNotifDate = (notif: Notifications.Notification): string => {
    // expo-notifications .date is seconds on iOS, ms on Android
    const rawMs = notif.date > 1e10 ? notif.date : notif.date * 1000;
    const d = new Date(rawMs);
    const now = new Date();
    const todayMidnight = new Date(now); todayMidnight.setHours(0, 0, 0, 0);
    const notifMidnight = new Date(d); notifMidnight.setHours(0, 0, 0, 0);
    const diffDays = Math.round((todayMidnight.getTime() - notifMidnight.getTime()) / 86400000);
    const timeStr = formatTime(d.getHours(), d.getMinutes(), locale);
    if (diffDays === 0) return (t as (k: string) => string)('care.nextWateringToday').replace('{time}', timeStr);
    if (diffDays === 1) return (t as (k: string) => string)('care.lastWateredYesterday');
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(d);
  };

  const navigateToCareDate = (date: Date) => {
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    careNavStore.set(iso);
    closeNotif();
    router.push('/(tabs)/care');
  };

  const hasAnyTasks = tasks.some((task) => validPlantIds.has(task.plantId));

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <Animated.View
        style={[styles.orbSmall, { transform: [{ scale: pulseAnim }] }]}
        pointerEvents="none"
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.logoRow}>
            <PlantLensLogo />
            <Text style={styles.appName}>PlantLens</Text>
          </View>
          <View style={styles.headerActions}>
            <HeaderIconButton icon={Bell}     onPress={openNotif}                          accessibilityLabel={t('home.notificationsTitle')} />
            <HeaderIconButton icon={Settings} onPress={() => router.push('/settings')}     accessibilityLabel={t('profile.settings')} />
            <HeaderIconButton icon={User}     onPress={() => router.push('/profile')}      accessibilityLabel={t('tabs.profile')} />
          </View>
        </View>

        {/* Hero section */}
        <View style={styles.heroSection}>
          <Animated.View style={{ opacity: heroFade, transform: [{ scale: heroScale }] }}>
            <View style={styles.heroPhotoPanel}>
              <Image
                source={require('../../../assets/images/flower-lily-pink.png')}
                style={styles.heroPhotoImg}
                resizeMode="contain"
              />
            </View>
          </Animated.View>
          <Text style={styles.tagline}>
            {t('home.tagline')}{'\n'}
            <Text style={styles.taglineAccent}>{t('home.taglineAccent')}</Text>
          </Text>
          <Text style={styles.subtitle}>{t('home.subtitle')}</Text>
        </View>

        {/* CTA Buttons */}
        <View style={styles.ctaContainer}>
          <GreenButton
            label={t('home.identifyWithCamera')}
            onPress={() => router.push('/identify')}
            style={styles.ctaBtn}
          />
          <GreenButton
            label={t('home.uploadFromGallery')}
            onPress={handleUploadPhoto}
            variant="secondary"
            style={styles.ctaBtn}
          />
        </View>

        {/* Stats pills */}
        <View style={styles.statsRow}>
          {[
            { Icon: Leaf,  value: plants.length.toString(), label: t('home.identified') },
            { Icon: Globe, value: '10K+',                  label: t('home.species') },
            { Icon: Zap,   value: '< 5s',                  label: t('home.speed') },
          ].map((s) => (
            <View key={s.label} style={styles.statPill}>
              <s.Icon size={20} color={Colors.darkGreen} />
              <Text style={styles.statValue}>{s.value}</Text>
              <Text style={styles.statLabel}>{s.label}</Text>
            </View>
          ))}
        </View>

        {/* Recent identifications */}
        {recentPlants.length > 0 && (
          <View style={styles.recentSection}>
            <FloralDivider width={320} />
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('home.recentIdentifications')}</Text>
              <TouchableOpacity onPress={() => router.push('/collection')}>
                <Text style={styles.seeAll}>{t('home.seeAll')}</Text>
              </TouchableOpacity>
            </View>
            {recentPlants.map((plant) => (
              <PlantCard
                key={plant.id}
                name={plant.name}
                scientificName={plant.scientificName}
                imageUri={plant.imageUri}
                confidence={plant.confidence}
                dateIdentified={plant.dateIdentified}
              />
            ))}
          </View>
        )}

        {/* Bottom spacing */}
        <View style={{ height: 24 }} />
      </ScrollView>

      {/* ── Notification panel ── */}
      <Modal
        visible={isNotifOpen}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={closeNotif}
      >
        {/* Backdrop */}
        <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={closeNotif} activeOpacity={1} />
        </Animated.View>

        {/* Sliding panel */}
        <Animated.View
          style={[
            styles.notifPanel,
            { paddingTop: insets.top + 16, transform: [{ translateY: notifSlide }] },
          ]}
        >
          {/* Panel header */}
          <View style={styles.notifPanelHeader}>
            <Text style={styles.notifPanelTitle}>{t('home.notificationsTitle')}</Text>
            <TouchableOpacity onPress={closeNotif} style={styles.notifCloseBtn} activeOpacity={0.75}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
                <Path d="M18 6L6 18" stroke={Colors.textMuted} strokeWidth={2.2} strokeLinecap="round" />
                <Path d="M6 6L18 18" stroke={Colors.textMuted} strokeWidth={2.2} strokeLinecap="round" />
              </Svg>
            </TouchableOpacity>
          </View>

          {/* Divider */}
          <View style={styles.notifDivider} />

          {!hasAnyTasks ? (
            /* ── No tasks at all: empty state ── */
            <View style={styles.notifEmptyState}>
              <View style={styles.notifIconWrap}>
                <Svg width={36} height={36} viewBox="0 0 24 24" fill="none">
                  <Path
                    d="M12 22C13.1 22 14 21.1 14 20H10C10 21.1 10.9 22 12 22ZM18 16V11C18 7.9 16.4 5.4 13.5 4.7V4C13.5 3.2 12.8 2.5 12 2.5C11.2 2.5 10.5 3.2 10.5 4V4.7C7.6 5.4 6 7.9 6 11V16L4 18V19H20V18L18 16Z"
                    fill={Colors.primaryGreen}
                  />
                </Svg>
              </View>
              <Text style={styles.notifEmptyTitle}>{t('home.notificationsEmptyTitle')}</Text>
              <Text style={styles.notifEmptyText}>{t('home.notificationsEmptyText')}</Text>
              <TouchableOpacity
                style={styles.notifAddBtn}
                onPress={() => { closeNotif(); router.push('/(tabs)/care'); }}
                activeOpacity={0.82}
              >
                <Text style={styles.notifAddBtnText}>{(t as (k: string) => string)('home.notifAddReminder')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            /* ── Has tasks: upcoming + recent ── */
            <ScrollView
              style={styles.notifScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 8 }}
            >
              {/* Upcoming section */}
              <Text style={styles.notifSectionLabel}>{(t as (k: string) => string)('home.notifUpcoming')}</Text>
              {upcomingItems.map(({ task, plant, nextDate }) => {
                const uri = plant ? resolveImageUri(plant.imageUri) : null;
                const name = plant ? shortPlantName(plant.name) : '—';
                const dateLabel = formatUpcomingDate(nextDate);
                return (
                  <TouchableOpacity
                    key={task.id}
                    style={styles.notifItem}
                    onPress={() => navigateToCareDate(nextDate)}
                    activeOpacity={0.78}
                  >
                    {uri ? (
                      <ExpoImage
                        source={{ uri }}
                        style={styles.notifItemImg}
                        contentFit="cover"
                      />
                    ) : (
                      <View style={[styles.notifItemImg, styles.notifItemImgPlaceholder]}>
                        <Text style={{ fontSize: 18 }}>🌿</Text>
                      </View>
                    )}
                    <View style={styles.notifItemBody}>
                      <Text style={styles.notifItemName} numberOfLines={1}>{name}</Text>
                      <Text style={styles.notifItemDate}>💧 {dateLabel}</Text>
                    </View>
                    <Text style={styles.notifItemChevron}>›</Text>
                  </TouchableOpacity>
                );
              })}

              {/* Recent section (delivered notifications still in notification centre) */}
              {presentedNotifs.length > 0 && (
                <>
                  <Text style={[styles.notifSectionLabel, { marginTop: 16 }]}>
                    {(t as (k: string) => string)('home.notifRecent')}
                  </Text>
                  {presentedNotifs.slice(0, 5).map((notif) => (
                    <View key={notif.request.identifier} style={styles.notifItem}>
                      <View style={[styles.notifItemImg, styles.notifItemImgDot]}>
                        <Text style={{ fontSize: 18 }}>💧</Text>
                      </View>
                      <View style={styles.notifItemBody}>
                        <Text style={styles.notifItemName} numberOfLines={1}>
                          {notif.request.content.title ?? ''}
                        </Text>
                        <Text style={styles.notifItemDate} numberOfLines={1}>
                          {notif.request.content.body ?? ''} · {formatNotifDate(notif)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </>
              )}
            </ScrollView>
          )}
        </Animated.View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.lightMintBg,
  },
  orbSmall: {
    position: 'absolute',
    bottom: 120,
    left: -40,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: 'rgba(45, 106, 79, 0.07)',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  appName: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
    letterSpacing: -0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroSection: {
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  heroPhotoPanel: {
    backgroundColor: '#F3F6F1',
    borderRadius: 26,
    width: 300,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#1B4332',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 8,
  },
  heroPhotoImg: {
    width: 300,
    height: 220,
  },
  tagline: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
    lineHeight: 40,
    fontFamily: 'Inter_700Bold',
    letterSpacing: -0.8,
    zIndex: 1,
  },
  taglineAccent: {
    color: Colors.darkGreen,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    fontFamily: 'Inter_400Regular',
    paddingHorizontal: 16,
  },
  ctaContainer: {
    gap: 12,
    marginTop: 4,
  },
  ctaBtn: {
    alignSelf: 'stretch',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  statPill: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },
  statLabel: {
    fontSize: 11,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
  },
  recentSection: {
    marginTop: 8,
    gap: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },
  seeAll: {
    fontSize: 13,
    color: Colors.darkGreen,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },
  // ── Notification modal ──
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  notifPanel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.white,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: 28,
    maxHeight: '78%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 16,
  },
  notifPanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  notifPanelTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },
  notifCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.lightMintBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifDivider: {
    height: 1,
    backgroundColor: Colors.lightMintBg,
    marginBottom: 16,
  },
  notifScroll: {
    flexShrink: 1,
  },
  notifSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: Colors.textMuted,
    fontFamily: 'Inter_700Bold',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  notifItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#EEF3EE',
  },
  notifItemImg: {
    width: 44,
    height: 44,
    borderRadius: 12,
    overflow: 'hidden',
  },
  notifItemImgPlaceholder: {
    backgroundColor: '#DDF0E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifItemImgDot: {
    backgroundColor: '#E6F4EC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifItemBody: {
    flex: 1,
    gap: 2,
  },
  notifItemName: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    fontFamily: 'Inter_600SemiBold',
  },
  notifItemDate: {
    fontSize: 12,
    color: Colors.textMuted,
    fontFamily: 'Inter_400Regular',
  },
  notifItemChevron: {
    fontSize: 20,
    color: Colors.textMuted,
    lineHeight: 24,
  },
  // Empty state
  notifEmptyState: {
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  notifIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.lightMintBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  notifEmptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: 'Inter_700Bold',
  },
  notifEmptyText: {
    fontSize: 14,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
    fontFamily: 'Inter_400Regular',
    paddingHorizontal: 16,
  },
  notifAddBtn: {
    marginTop: 4,
    backgroundColor: Colors.darkGreen,
    borderRadius: 14,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  notifAddBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.white,
    fontFamily: 'Inter_700Bold',
  },
});
