import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '@/api/config';
import {
  Inter_400Regular,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts as useInter,
} from '@expo-google-fonts/inter';
import {
  PlayfairDisplay_400Regular_Italic,
  PlayfairDisplay_700Bold,
  useFonts as usePlayfair,
} from '@expo-google-fonts/playfair-display';
import { Redirect, Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { LocaleProvider } from '@/contexts/LocaleContext';
import { ONBOARDING_KEY } from '@/app/onboarding';
import { DEV_ALWAYS_SHOW_ONBOARDING } from '@/constants/config';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

if (Platform.OS === 'android') {
  Notifications.setNotificationChannelAsync('default', {
    name: 'Watering reminders',
    importance: Notifications.AndroidImportance.HIGH,
  }).catch(() => {});
}

// Keys written during onboarding that must be cleared when resetting the flow.
// Plant collection, language and streak are intentionally excluded.
const ONBOARDING_KEYS_TO_CLEAR = [ONBOARDING_KEY, 'plantlens_is_premium'];

export default function RootLayout() {
  // Warm up Railway on app start — fire and forget, never shows errors
  useEffect(() => { fetch(`${API_BASE_URL}/health`).catch(() => {}); }, []);

  const [interLoaded] = useInter({ Inter_400Regular, Inter_600SemiBold, Inter_700Bold });
  const [playfairLoaded] = usePlayfair({
    PlayfairDisplay_700Bold,
    PlayfairDisplay_400Regular_Italic,
  });
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(() => {
      router.push('/(tabs)/care');
    });
    return () => sub.remove();
  }, [router]);

  useEffect(() => {
    if (!interLoaded || !playfairLoaded) return;
    const check = async () => {
      if (__DEV__ && DEV_ALWAYS_SHOW_ONBOARDING) {
        // Dev-only: wipe onboarding state so the full flow reruns every launch.
        // __DEV__ is false in EAS preview/production — App Store users are unaffected.
        await AsyncStorage.multiRemove(ONBOARDING_KEYS_TO_CLEAR);
        setNeedsOnboarding(true);
        setOnboardingChecked(true);
        return;
      }
      const v = await AsyncStorage.getItem(ONBOARDING_KEY);
      setNeedsOnboarding(!v);
      setOnboardingChecked(true);
    };
    check();
  }, [interLoaded, playfairLoaded]);

  if (!interLoaded || !playfairLoaded || !onboardingChecked) {
    return <View style={{ flex: 1, backgroundColor: '#F0FDF4' }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <LocaleProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen
          name="identify"
          options={{ animation: 'slide_from_bottom', gestureEnabled: true }}
        />
        <Stack.Screen name="result" options={{ headerShown: false, animation: 'slide_from_right' }} />
        <Stack.Screen
          name="language-picker"
          options={{ headerShown: false, animation: 'slide_from_right' }}
        />
        <Stack.Screen name="plant-detail" options={{ headerShown: false, animation: 'slide_from_right' }} />
        <Stack.Screen name="profile" options={{ headerShown: false, animation: 'slide_from_right' }} />
        <Stack.Screen name="settings" options={{ headerShown: false, animation: 'slide_from_right' }} />
        <Stack.Screen name="guide-detail" options={{ headerShown: false, animation: 'slide_from_right' }} />
        <Stack.Screen name="diagnose" options={{ animation: 'slide_from_bottom', gestureEnabled: true }} />
        <Stack.Screen name="diagnosis-result" options={{ headerShown: false, animation: 'slide_from_right' }} />
      </Stack>
      {needsOnboarding && <Redirect href="/onboarding" />}
    </LocaleProvider>
    </GestureHandlerRootView>
  );
}
