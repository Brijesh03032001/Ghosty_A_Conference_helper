// React Navigation setup: a native stack at the root (auth gate + detail
// screens) and five bottom tabs. The recording banner floats above every
// screen except Capture.

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, NavigationContainer, Theme, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Session } from '@supabase/supabase-js';

import { RecordingBanner } from '../components/RecordingBanner';
import { markAppReady, navigationIntegration, setMonitoringUser } from '../lib/monitoring';
import { supabase } from '../lib/supabase';
import { configureNotificationDisplay } from '../notifications/reminders';
import { useReminders } from '../notifications/useReminders';
import { startNetworkMonitor } from '../offline/useNetworkStore';
import { CaptureScreen } from '../screens/CaptureScreen';
import { ContactDetailScreen } from '../screens/ContactDetailScreen';
import { DraftScreen } from '../screens/DraftScreen';
import { EventDetailScreen, EventsScreen } from '../screens/EventsScreen';
import { FollowUpScreen } from '../screens/FollowUpScreen';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { QRScreen } from '../screens/QRScreen';
import { ScanQRScreen } from '../screens/ScanQRScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { LoadErrorScreen, LoadingScreen } from '../screens/StatusScreen';
import { WandScreen } from '../screens/WandScreen';
import { useGhostyStore } from '../store/useGhostyStore';
import { startQueueTriggers, useQueueStore } from '../store/useQueueStore';
import { useRecorderStore } from '../store/useRecorderStore';
import { startLiveSync } from '../sync/liveSync';
import { colors } from '../theme/colors';
import { TabBar } from './TabBar';
import { RootStackParamList, TabParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

// Watch the connection and sync the offline queue whenever it comes back.
startNetworkMonitor();
startQueueTriggers();
configureNotificationDisplay();
const Tab = createBottomTabNavigator<TabParamList>();

const theme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.amber,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border
  }
};

function MainTabs() {
  return (
    <Tab.Navigator
      initialRouteName="Capture"
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}
    >
      <Tab.Screen name="Capture" component={CaptureScreen} />
      <Tab.Screen name="Events" component={EventsScreen} />
      <Tab.Screen name="FollowUp" component={FollowUpScreen} />
      <Tab.Screen name="Wand" component={WandScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const [routeName, setRouteName] = useState<string | undefined>();
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const phase = useGhostyStore((state) => state.phase);
  const loadError = useGhostyStore((state) => state.loadError);
  const profile = useGhostyStore((state) => state.profile);
  const load = useGhostyStore((state) => state.load);
  const clear = useGhostyStore((state) => state.clear);
  const refreshAging = useGhostyStore((state) => state.refreshAging);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCheckingSession(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  useEffect(() => {
    setMonitoringUser(userId);
    if (userId) {
      load(userId);
    } else {
      clear();
      useQueueStore.getState().reset();
    }
  }, [userId, load, clear]);

  // Once the user's data is loaded, load their offline queue (and recover an
  // interrupted recording) so pending captures sync.
  useEffect(() => {
    if (userId && phase === 'ready') {
      const activeSession = useRecorderStore.getState().session?.id;
      useQueueStore.getState().hydrate(userId, activeSession ? [activeSession] : []);
    }
  }, [userId, phase]);

  // Live sync: changes made on the user's other devices appear here as they happen.
  useEffect(() => {
    if (!userId || phase !== 'ready') return;
    return startLiveSync(userId);
  }, [userId, phase]);

  // Scores age with time, so recompute them when the app comes back to the foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshAging();
    });
    return () => subscription.remove();
  }, [refreshAging]);

  const ready = Boolean(userId && phase === 'ready' && profile?.onboardedAt);

  // Follow-up reminders: keep them scheduled, and open the draft when one is tapped.
  useReminders(ready, (data) => {
    const contactExists = data.contactId && useGhostyStore.getState().contacts.some((c) => c.id === data.contactId);
    if (contactExists && data.contactId) navigationRef.navigate('Draft', { contactId: data.contactId });
    else navigationRef.navigate('Main', { screen: 'FollowUp' });
  });

  // Startup ends at the first screen the user can use, with their data loaded.
  const firstScreen = checkingSession
    ? null
    : !userId
      ? 'SignIn'
      : phase === 'error'
        ? 'LoadError'
        : phase !== 'ready' || !profile
          ? null
          : profile.onboardedAt
            ? 'Capture'
            : 'Onboarding';
  useEffect(() => {
    if (firstScreen) markAppReady(firstScreen);
  }, [firstScreen]);

  let screens;
  if (checkingSession) {
    screens = <Stack.Screen name="Loading">{() => <LoadingScreen label="Starting Ghosty…" />}</Stack.Screen>;
  } else if (!userId) {
    screens = <Stack.Screen name="SignIn" component={SignInScreen} />;
  } else if (phase === 'error') {
    screens = (
      <Stack.Screen name="LoadError">
        {() => (
          <LoadErrorScreen
            message={loadError ?? 'Unknown error.'}
            onRetry={() => load(userId)}
            onSignOut={() => supabase.auth.signOut()}
          />
        )}
      </Stack.Screen>
    );
  } else if (phase !== 'ready' || !profile) {
    screens = <Stack.Screen name="Loading">{() => <LoadingScreen />}</Stack.Screen>;
  } else if (!profile.onboardedAt) {
    screens = <Stack.Screen name="Onboarding" component={OnboardingScreen} />;
  } else {
    screens = (
      <>
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen name="EventDetail" component={EventDetailScreen} />
        <Stack.Screen name="ContactDetail" component={ContactDetailScreen} />
        <Stack.Screen name="Draft" component={DraftScreen} />
        <Stack.Screen name="QR" component={QRScreen} />
        <Stack.Screen name="ScanQR" component={ScanQRScreen} />
      </>
    );
  }

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={theme}
      onReady={() => {
        navigationIntegration.registerNavigationContainer(navigationRef);
        setRouteName(navigationRef.getCurrentRoute()?.name);
      }}
      onStateChange={() => setRouteName(navigationRef.getCurrentRoute()?.name)}
    >
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: colors.background }
        }}
      >
        {screens}
      </Stack.Navigator>
      <RecordingBanner
        visible={ready && routeName !== 'Capture'}
        onOpenCapture={() => navigationRef.navigate('Main', { screen: 'Capture' })}
        onOpenDraft={(contactId) => navigationRef.navigate('Draft', { contactId })}
        onOpenContact={(contactId) => navigationRef.navigate('ContactDetail', { contactId, attached: true })}
      />
    </NavigationContainer>
  );
}
