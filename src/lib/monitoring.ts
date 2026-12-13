/**
 * Crash and performance monitoring (Sentry), plus the startup timer.
 *
 * Sentry starts only when EXPO_PUBLIC_SENTRY_DSN is set. It records crashes and
 * unhandled errors, crash-free sessions, screen loads (React Navigation), the
 * startup time and capture syncs that fail for good. It sends no personal data:
 * the user is identified by account id only, and transcripts, contact details
 * and console output are never attached.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { ComponentType } from 'react';

import { jsStartedAt } from './startup';

const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim();
export const isMonitoringEnabled = Boolean(dsn);

/**
 * The Developer section in Profile (simulate offline, startup times). Always on
 * in development; a production bundle shows it only when built with
 * EXPO_PUBLIC_DIAGNOSTICS=1, which is how startup is measured and E2E tests run.
 */
export const showDiagnostics = __DEV__ || process.env.EXPO_PUBLIC_DIAGNOSTICS === '1';

export const navigationIntegration = Sentry.reactNavigationIntegration({ enableTimeToInitialDisplay: true });

export function initMonitoring() {
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: __DEV__ ? 'development' : 'production',
    sendDefaultPii: false,
    enableAutoSessionTracking: true,
    tracesSampleRate: __DEV__ ? 1 : 0.2,
    integrations: [navigationIntegration],
    beforeBreadcrumb(breadcrumb) {
      // Console output can include transcripts, so it never leaves the phone.
      return breadcrumb.category === 'console' ? null : breadcrumb;
    }
  });
}

export function wrapRoot<P extends Record<string, unknown>>(Root: ComponentType<P>): ComponentType<P> {
  return dsn ? Sentry.wrap(Root) : Root;
}

export function setMonitoringUser(userId: string | null) {
  if (dsn) Sentry.setUser(userId ? { id: userId } : null);
}

/** A step in a flow, kept with any later error report. */
export function breadcrumb(category: string, message: string) {
  if (dsn) Sentry.addBreadcrumb({ category, message, level: 'info' });
}

/** Report an unexpected failure. Tags must not contain personal data. */
export function reportError(error: unknown, tags: Record<string, string>) {
  if (dsn) Sentry.captureException(error, { tags });
}

// ---------------------------------------------------------------------------
// Startup time: from JS start to the first screen the user can use (with their
// data loaded). Logged, kept on the phone (last 20) and sent to Sentry.
// ---------------------------------------------------------------------------

export interface StartupSample {
  ms: number;
  screen: string;
  at: string;
  bundle: 'development' | 'production';
}

const STARTUP_KEY = 'ghosty.startup.v1';
const STARTUP_KEEP = 20;
let startupReported = false;

export function markAppReady(screen: string) {
  if (startupReported) return;
  startupReported = true;
  // Wait for the frame that draws the screen.
  requestAnimationFrame(() => {
    const finishedAt = Date.now();
    const sample: StartupSample = {
      ms: finishedAt - jsStartedAt,
      screen,
      at: new Date(finishedAt).toISOString(),
      bundle: __DEV__ ? 'development' : 'production'
    };
    console.log(`[startup] ${screen} ready ${sample.ms} ms after JS start (${sample.bundle} bundle)`);
    saveStartupSample(sample).catch(() => undefined);
    if (dsn) {
      Sentry.startInactiveSpan({
        name: `Startup to ${screen}`,
        op: 'app.start.js',
        startTime: jsStartedAt / 1000,
        forceTransaction: true,
        attributes: { 'startup.screen': screen, 'startup.bundle': sample.bundle }
      }).end(finishedAt / 1000);
    }
  });
}

async function saveStartupSample(sample: StartupSample) {
  const samples = await loadStartupSamples();
  await AsyncStorage.setItem(STARTUP_KEY, JSON.stringify([sample, ...samples].slice(0, STARTUP_KEEP)));
}

export async function loadStartupSamples(): Promise<StartupSample[]> {
  try {
    const raw = await AsyncStorage.getItem(STARTUP_KEY);
    return raw ? (JSON.parse(raw) as StartupSample[]) : [];
  } catch {
    return [];
  }
}

export async function clearStartupSamples() {
  await AsyncStorage.removeItem(STARTUP_KEY);
}
