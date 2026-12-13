import * as Sentry from '@sentry/react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { wrapRoot } from './src/lib/monitoring';
import { isSupabaseConfigured } from './src/lib/supabase';
import { RootNavigator } from './src/navigation/RootNavigator';
import { CrashScreen, SetupRequiredScreen } from './src/screens/StatusScreen';

function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Sentry.ErrorBoundary fallback={({ resetError }) => <CrashScreen onRetry={resetError} />}>
        {isSupabaseConfigured ? <RootNavigator /> : <SetupRequiredScreen />}
      </Sentry.ErrorBoundary>
    </SafeAreaProvider>
  );
}

export default wrapRoot(App);
