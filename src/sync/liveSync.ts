/**
 * Live sync across the user's devices with Supabase Realtime.
 *
 * One channel listens for row changes on the user's five tables. Realtime
 * checks inserts and updates against the subscriber's Row-Level Security
 * policies, so only the user's own rows arrive (the filters below also keep
 * the traffic down). Deletes can't be filtered or RLS-checked by Realtime, so
 * they arrive as bare ids and only remove rows this user already has. Each change is applied to the Zustand store in place; the apply step
 * is idempotent, so the echo of this device's own writes changes nothing.
 *
 * Changes made while the socket was down are never replayed by Realtime, so
 * every time the channel (re)subscribes, the store reloads in the background
 * to fill the gap. While the phone is offline (or "Simulate offline" is on)
 * the channel is closed, and it reopens when the connection returns.
 */

import { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';

import { breadcrumb, reportError, showDiagnostics } from '../lib/monitoring';
import { supabase } from '../lib/supabase';
import { useNetworkStore } from '../offline/useNetworkStore';
import { RemoteChange, useGhostyStore } from '../store/useGhostyStore';

type Table = RemoteChange['table'];
const TABLES: Table[] = ['profiles', 'events', 'contacts', 'follow_ups', 'captures'];
/** A reconnect right after a full load needs no second load. */
const FRESH_LOAD_MS = 3000;

export type LiveSyncStatus = 'off' | 'connecting' | 'live' | 'offline';

let status: LiveSyncStatus = 'off';
const listeners = new Set<(status: LiveSyncStatus) => void>();
let lastChangeAt: number | null = null;
/** Milliseconds from the server committing a change to this phone applying it (newest last). */
const latencies: number[] = [];
const MAX_LATENCY_SAMPLES = 100;

function setStatus(next: LiveSyncStatus) {
  status = next;
  listeners.forEach((listener) => listener(next));
}

export function getLiveSyncStatus() {
  return status;
}

export function onLiveSyncStatus(listener: (status: LiveSyncStatus) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** When the last change from another device (or an echo) arrived. */
export function lastLiveChangeAt() {
  return lastChangeAt;
}

/** Recent commit-to-applied delays in ms (Profile → Developer shows the median). */
export function liveSyncLatencies(): readonly number[] {
  return latencies;
}

function recordLatency(commitTimestamp: string | undefined, table: string, type: string) {
  const committed = commitTimestamp ? Date.parse(commitTimestamp) : NaN;
  if (Number.isNaN(committed)) return;
  const ms = Math.max(0, Date.now() - committed);
  latencies.push(ms);
  if (latencies.length > MAX_LATENCY_SAMPLES) latencies.shift();
  if (__DEV__ || showDiagnostics) console.log(`[sync] ${table} ${type} applied ${ms} ms after commit`);
}

/** Turn a Realtime payload into a store change. Exported for tests. */
export function toRemoteChange(table: Table, payload: RealtimePostgresChangesPayload<Record<string, unknown>>): RemoteChange | null {
  if (payload.eventType === 'DELETE') {
    const id = (payload.old as { id?: unknown }).id;
    return typeof id === 'string' ? { table, type: 'DELETE', id } : null;
  }
  const row = payload.new as { id?: unknown };
  if (typeof row.id !== 'string') return null;
  return { table, type: payload.eventType, row } as RemoteChange;
}

function openChannel(userId: string): RealtimeChannel {
  let channel = supabase.channel(`ghosty-sync:${userId}`);
  for (const table of TABLES) {
    const onChange = (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
      const change = toRemoteChange(table, payload);
      if (!change) return;
      lastChangeAt = Date.now();
      useGhostyStore.getState().applyRemoteChange(change);
      recordLatency(payload.commit_timestamp, table, payload.eventType);
    };
    const filter = table === 'profiles' ? `id=eq.${userId}` : `user_id=eq.${userId}`;
    channel = channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, onChange)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, onChange);
    // Realtime can't filter DELETE events (the old row carries only its id) or
    // check RLS for a row that no longer exists, so deletes come unfiltered:
    // just the id of any deleted row in the table. Applying one is a no-op
    // unless that id is one of this user's rows. Profiles are never deleted
    // while signed in.
    if (table !== 'profiles') {
      channel = channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, onChange);
    }
  }
  setStatus('connecting');
  return channel.subscribe((state, error) => {
    if (state === 'SUBSCRIBED') {
      setStatus('live');
      breadcrumb('sync', 'live sync subscribed');
      const { loadedAt, refresh } = useGhostyStore.getState();
      if (Date.now() - loadedAt > FRESH_LOAD_MS) {
        refresh().catch((refreshError: unknown) => reportError(refreshError, { area: 'sync', step: 'gap-reload' }));
      }
    } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
      // supabase-js retries on its own; the reload on the next SUBSCRIBED fills the gap.
      setStatus('connecting');
      if (error) breadcrumb('sync', `live sync ${state}: ${error.message}`);
    } else if (state === 'CLOSED') {
      setStatus(useNetworkStore.getState().connected && !useNetworkStore.getState().simulateOffline ? 'off' : 'offline');
    }
  });
}

/**
 * Start live sync for a signed-in user whose data has loaded. Returns a stop
 * function (call it on sign-out).
 */
export function startLiveSync(userId: string): () => void {
  let channel: RealtimeChannel | null = null;
  const online = () => {
    const network = useNetworkStore.getState();
    return network.connected && !network.simulateOffline;
  };

  const apply = () => {
    if (online() && !channel) {
      channel = openChannel(userId);
    } else if (!online() && channel) {
      const closing = channel;
      channel = null;
      supabase.removeChannel(closing).catch(() => undefined);
      setStatus('offline');
    }
  };

  apply();
  const unsubscribe = useNetworkStore.subscribe(apply);
  return () => {
    unsubscribe();
    if (channel) supabase.removeChannel(channel).catch(() => undefined);
    channel = null;
    setStatus('off');
  };
}
