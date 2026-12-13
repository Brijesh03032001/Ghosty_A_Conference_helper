// Full-screen states shown before the main app: missing setup, loading, and
// load errors.

import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, SecondaryButton } from '../components/ui';
import { colors } from '../theme/colors';

export function SetupRequiredScreen() {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Ghosty isn’t connected yet</Text>
      <Text style={styles.body}>
        Add your Supabase project to the .env file in the project folder, then restart Expo:
      </Text>
      <Text style={styles.code}>
        EXPO_PUBLIC_SUPABASE_URL=https://…supabase.co{'\n'}EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
      </Text>
      <Text style={styles.body}>See “Backend setup” in the README for the full steps.</Text>
    </View>
  );
}

export function LoadingScreen({ label = 'Loading your network…' }: { label?: string }) {
  return (
    <View style={[styles.screen, styles.center]}>
      <ActivityIndicator color={colors.amber} size="large" />
      <Text style={styles.body}>{label}</Text>
    </View>
  );
}

export function LoadErrorScreen({
  message,
  onRetry,
  onSignOut
}: {
  message: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Couldn’t load your data</Text>
      <Text style={styles.body}>{message}</Text>
      <PrimaryButton label="Try again" onPress={onRetry} />
      <SecondaryButton label="Sign out" onPress={onSignOut} />
    </View>
  );
}

/** Shown if a screen crashes; the error has already been reported (when Sentry is on). */
export function CrashScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.body}>
        Ghosty hit an error on this screen. Your captures are saved on your phone and in your account, so nothing is lost.
      </Text>
      <PrimaryButton label="Back to Ghosty" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 24,
    paddingTop: 96,
    gap: 16
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 0
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900'
  },
  body: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 22
  },
  code: {
    color: colors.amber,
    fontFamily: 'Courier',
    fontSize: 13,
    lineHeight: 20,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14
  }
});
