/**
 * Offline-first capture queue (Zustand + AsyncStorage + expo-file-system).
 *
 * Every capture (voice memo, typed note or scanned QR) is written to the
 * phone first, then synced: transcribe → analyze → save to Supabase. Each
 * finished step is stored on the item, so after a crash or a dropped
 * connection the work resumes where it stopped instead of starting over.
 *
 * Saves use row ids fixed when the item is created, so retrying a sync
 * updates the same rows and can never create a duplicate contact.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { breadcrumb, reportError } from '../lib/monitoring';
import { chunkExists, currentChunkUri, deleteCaptureFiles, listCaptureFolders } from '../offline/files';
import { isOnline, useNetworkStore } from '../offline/useNetworkStore';
import { isRetryable, transcribeFile } from '../services/ai';
import { CaptureAnalysis, CaptureSource } from '../types';
import { useGhostyStore } from './useGhostyStore';

export type QueueStage = 'waiting' | 'transcribing' | 'analyzing' | 'saving' | 'needs_review' | 'failed' | 'done';

export interface QueueChunk {
  uri: string;
  /** null until transcribed; '' if the chunk was silent. */
  transcript: string | null;
}

/** Details already known exactly (e.g. from a scanned QR code) that override the AI. */
export interface ContactPrefill {
  name?: string;
  email?: string;
  linkedin?: string;
  role?: string;
  company?: string;
}

export interface QueueItem {
  /** Also the id of the capture row in Postgres. */
  id: string;
  /** Id the new contact row will get. */
  contactId: string;
  createdAt: string;
  source: CaptureSource;
  eventId: string | null;
  /** The booth's company, if captured at one. */
  company: string;
  chunks: QueueChunk[];
  transcript: string;
  prefill: ContactPrefill | null;
  analysis: CaptureAnalysis | null;
  stage: QueueStage;
  attempts: number;
  nextAttemptAt: number | null;
  error: string | null;
  resultContactId: string | null;
  /** True when the capture was added to a contact that already existed. */
  attached: boolean;
  draftsError: string | null;
  recovered: boolean;
}

export interface NewQueueItem {
  id?: string;
  source: CaptureSource;
  eventId: string | null;
  company?: string;
  chunks?: QueueChunk[];
  transcript?: string;
  prefill?: ContactPrefill | null;
  recovered?: boolean;
  stage?: QueueStage;
  error?: string | null;
}

/** A recording in progress, saved so it can be recovered if the app dies mid-memo. */
export interface RecordingMarker {
  id: string;
  eventId: string | null;
  company: string;
  chunks: QueueChunk[];
  startedAt: string;
}

const QUEUE_PREFIX = 'ghosty.queue.v1.';
const MARKER_PREFIX = 'ghosty.recording.v1.';
const queueKey = (userId: string) => `${QUEUE_PREFIX}${userId}`;
const markerKey = (userId: string) => `${MARKER_PREFIX}${userId}`;
const MAX_BACKOFF_MS = 5 * 60_000;

const TRANSIENT_STAGES: QueueStage[] = ['transcribing', 'analyzing', 'saving'];

interface QueueState {
  userId: string | null;
  items: QueueItem[];
  hydrated: boolean;
  processing: boolean;

  hydrate: (userId: string, keepFolders?: string[]) => Promise<void>;
  reset: () => void;
  enqueue: (input: NewQueueItem) => Promise<QueueItem>;
  retry: (id: string) => void;
  discard: (id: string) => Promise<void>;
  forget: (id: string) => void;
  /** Sync whatever is due. `now` also skips the backoff wait (the connection just came back). */
  kick: (now?: boolean) => void;
}

/** 5s, 15s, 45s, 2m15s, then every 5 minutes. */
export function backoffMs(attempts: number) {
  return Math.min(MAX_BACKOFF_MS, 5000 * 3 ** Math.max(0, attempts - 1));
}

function isNetworkFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return error instanceof TypeError || /network|fetch|timed? ?out|offline|connection/i.test(message);
}

function applyPrefill(analysis: CaptureAnalysis, prefill: ContactPrefill | null): CaptureAnalysis {
  if (!prefill) return analysis;
  const known = Object.entries(prefill).filter(([, value]) => typeof value === 'string' && value.trim());
  if (!known.length) return analysis;
  const contact = { ...analysis.contact };
  for (const [key, value] of known) {
    (contact as Record<string, unknown>)[key] = (value as string).trim();
  }
  return {
    ...analysis,
    contact: { ...contact, uncertainFields: contact.uncertainFields.filter((field) => !prefill[field as keyof ContactPrefill]) }
  };
}

/**
 * Capture ids that any account on this phone still needs (its queue or an
 * interrupted recording), or null if they couldn't be read.
 */
async function capturesInUse(): Promise<Set<string> | null> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(
      (key) => key.startsWith(QUEUE_PREFIX) || key.startsWith(MARKER_PREFIX)
    );
    const ids = new Set<string>();
    for (const [, value] of await AsyncStorage.multiGet(keys)) {
      if (!value) continue;
      const parsed = JSON.parse(value) as QueueItem[] | RecordingMarker | null;
      if (Array.isArray(parsed)) parsed.forEach((item) => ids.add(item.id));
      else if (parsed?.id) ids.add(parsed.id);
    }
    return ids;
  } catch {
    return null;
  }
}

const withCurrentUris = (chunks: QueueChunk[]) => chunks.map((chunk) => ({ ...chunk, uri: currentChunkUri(chunk.uri) }));

let retryTimer: ReturnType<typeof setTimeout> | null = null;

export const useQueueStore = create<QueueState>()((set, get) => {
  const persist = async () => {
    const { userId, items } = get();
    if (!userId) return;
    const durable = items.filter((item) => item.stage !== 'done');
    await AsyncStorage.setItem(queueKey(userId), JSON.stringify(durable)).catch(() => undefined);
  };

  const getItem = (id: string) => get().items.find((item) => item.id === id);

  const update = (id: string, patch: Partial<QueueItem>): QueueItem => {
    let next: QueueItem | undefined;
    set((state) => ({
      items: state.items.map((item) => {
        if (item.id !== id) return item;
        if (patch.stage && patch.stage !== item.stage) breadcrumb('queue', `${item.source} capture: ${patch.stage}`);
        next = { ...item, ...patch };
        return next;
      })
    }));
    persist();
    if (!next) throw new Error('Capture not found in the queue.');
    return next;
  };

  const scheduleRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    const due = get()
      .items.filter((item) => item.stage === 'waiting' && item.nextAttemptAt)
      .map((item) => item.nextAttemptAt as number);
    if (!due.length) return;
    const delay = Math.max(500, Math.min(...due) - Date.now());
    retryTimer = setTimeout(() => get().kick(), delay);
  };

  const processItem = async (id: string) => {
    let item = getItem(id);
    if (!item) return;
    try {
      // 1. Transcribe any chunks not done yet (some may already have live transcripts).
      if (item.source === 'voice' && !item.transcript) {
        for (let index = 0; index < item.chunks.length; index += 1) {
          const chunk = item.chunks[index];
          if (!chunk || chunk.transcript !== null) continue;
          item = update(id, { stage: 'transcribing' });
          const text = chunkExists(chunk.uri) ? await transcribeFile(chunk.uri) : '';
          item = update(id, {
            chunks: item.chunks.map((existing, position) =>
              position === index ? { ...existing, transcript: text } : existing
            )
          });
        }
        const transcript = item.chunks
          .map((chunk) => (chunk.transcript ?? '').trim())
          .filter(Boolean)
          .join(' ');
        if (!transcript) {
          update(id, { stage: 'needs_review', error: 'No speech was detected in this recording.' });
          return;
        }
        item = update(id, { transcript });
      }

      // 2. Build the contact card (once; the result is kept for retries).
      if (!item.analysis) {
        item = update(id, { stage: 'analyzing' });
        const ghosty = useGhostyStore.getState();
        const event = ghosty.events.find((candidate) => candidate.id === item?.eventId);
        const analysis = await ghosty.analyze(item.transcript, { company: item.company, eventTitle: event?.title });
        item = update(id, { analysis: applyPrefill(analysis, item.prefill) });
      }
      const analysis = item.analysis as CaptureAnalysis;

      // 3. Never save a contact without a name.
      if (!analysis.contact.name.trim()) {
        update(id, {
          stage: 'needs_review',
          error: 'Ghosty couldn’t tell who you met. Edit it as text to add their name, or discard it.'
        });
        return;
      }

      // 4. Save. Fixed ids make this safe to repeat.
      item = update(id, { stage: 'saving' });
      // Someone already saved (same email, or same name at the same company)
      // gets this conversation added instead of a duplicate contact.
      const name = analysis.contact.name.trim().toLowerCase();
      const company = (analysis.contact.company ?? '').trim().toLowerCase();
      const email = (analysis.contact.email ?? '').trim().toLowerCase();
      const existing = useGhostyStore
        .getState()
        .contacts.find(
          (contact) =>
            contact.id !== item?.contactId &&
            ((email !== '' && contact.email.trim().toLowerCase() === email) ||
              (contact.name.toLowerCase() === name && contact.company.toLowerCase() === company))
        );
      const { contact, draftsError, attached } = await useGhostyStore.getState().saveCapture({
        source: item.source,
        transcript: item.transcript,
        analysis,
        eventId: item.eventId,
        company: item.company || analysis.contact.company || '',
        attachToContactId: existing?.id ?? null,
        ids: { contactId: item.contactId, captureId: item.id }
      });
      deleteCaptureFiles(id);
      update(id, { stage: 'done', resultContactId: contact.id, attached, draftsError, error: null });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sync failed.';
      const current = getItem(id);
      if (!current) return;
      if (isRetryable(error) || isNetworkFailure(error)) {
        const attempts = current.attempts + 1;
        update(id, { stage: 'waiting', attempts, nextAttemptAt: Date.now() + backoffMs(attempts), error: message });
      } else {
        reportError(error, { area: 'sync', step: current.stage, source: current.source });
        update(id, { stage: 'failed', error: message });
      }
    }
  };

  const processQueue = async () => {
    if (get().processing || !get().hydrated || !isOnline()) return;
    set({ processing: true });
    try {
      for (;;) {
        if (!isOnline()) break;
        const now = Date.now();
        const next = get().items.find(
          (item) => item.stage === 'waiting' && (!item.nextAttemptAt || item.nextAttemptAt <= now)
        );
        if (!next) break;
        await processItem(next.id);
      }
    } finally {
      set({ processing: false });
      scheduleRetry();
    }
  };

  return {
    userId: null,
    items: [],
    hydrated: false,
    processing: false,

    hydrate: async (userId, keepFolders = []) => {
      set({ userId, hydrated: false });
      let items: QueueItem[] = [];
      try {
        const raw = await AsyncStorage.getItem(queueKey(userId));
        items = raw ? (JSON.parse(raw) as QueueItem[]) : [];
      } catch {
        items = [];
      }
      // Anything interrupted mid-step simply runs that step again.
      items = items.map((item) => ({
        ...item,
        chunks: withCurrentUris(item.chunks),
        ...(TRANSIENT_STAGES.includes(item.stage) ? { stage: 'waiting' as const, nextAttemptAt: null } : {})
      }));

      // Recover a memo that was still recording when the app was closed or crashed.
      try {
        const rawMarker = await AsyncStorage.getItem(markerKey(userId));
        const marker = rawMarker ? (JSON.parse(rawMarker) as RecordingMarker) : null;
        if (marker && !keepFolders.includes(marker.id) && !items.some((item) => item.id === marker.id)) {
          const chunks = withCurrentUris(marker.chunks).filter((chunk) => chunkExists(chunk.uri));
          if (chunks.length) {
            items.push(
              newItem({
                id: marker.id,
                source: 'voice',
                eventId: marker.eventId,
                company: marker.company,
                chunks,
                recovered: true,
                stage: 'needs_review',
                error: 'Recovered from a recording that was interrupted. Process it or discard it.'
              })
            );
          } else {
            deleteCaptureFiles(marker.id);
          }
        }
        if (marker && !keepFolders.includes(marker.id)) await AsyncStorage.removeItem(markerKey(userId));
      } catch {
        // No marker.
      }

      // Remove audio folders nothing refers to any more. Another account's
      // unsynced captures on this phone are kept for when it signs back in.
      const inUse = await capturesInUse();
      if (inUse) {
        const known = new Set([...inUse, ...items.map((item) => item.id), ...keepFolders]);
        for (const folder of listCaptureFolders()) {
          if (!known.has(folder)) deleteCaptureFiles(folder);
        }
      }

      set({ items, hydrated: true });
      await persist();
      get().kick();
    },

    reset: () => {
      if (retryTimer) clearTimeout(retryTimer);
      set({ userId: null, items: [], hydrated: false, processing: false });
    },

    enqueue: async (input) => {
      const item = newItem(input);
      set((state) => ({ items: [...state.items.filter((existing) => existing.id !== item.id), item] }));
      await persist();
      get().kick();
      return item;
    },

    retry: (id) => {
      const item = getItem(id);
      if (!item) return;
      update(id, { stage: 'waiting', attempts: 0, nextAttemptAt: null, error: null, recovered: false });
      get().kick();
    },

    discard: async (id) => {
      deleteCaptureFiles(id);
      set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
      await persist();
    },

    forget: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),

    kick: (now = false) => {
      if (now && get().items.some((item) => item.stage === 'waiting' && item.nextAttemptAt)) {
        set((state) => ({
          items: state.items.map((item) => (item.stage === 'waiting' ? { ...item, nextAttemptAt: null } : item))
        }));
      }
      processQueue().catch(() => undefined);
    }
  };
});

function newItem(input: NewQueueItem): QueueItem {
  return {
    id: input.id ?? randomUUID(),
    contactId: randomUUID(),
    createdAt: new Date().toISOString(),
    source: input.source,
    eventId: input.eventId,
    company: input.company ?? '',
    chunks: input.chunks ?? [],
    transcript: input.transcript ?? '',
    prefill: input.prefill ?? null,
    analysis: null,
    stage: input.stage ?? 'waiting',
    attempts: 0,
    nextAttemptAt: null,
    error: input.error ?? null,
    resultContactId: null,
    attached: false,
    draftsError: null,
    recovered: input.recovered ?? false
  };
}

// ---------------------------------------------------------------------------
// Recording marker (used by the recorder; read back by hydrate)
// ---------------------------------------------------------------------------

export async function saveRecordingMarker(marker: RecordingMarker | null) {
  const userId = useQueueStore.getState().userId ?? useGhostyStore.getState().userId;
  if (!userId) return;
  if (marker) {
    await AsyncStorage.setItem(markerKey(userId), JSON.stringify(marker)).catch(() => undefined);
  } else {
    await AsyncStorage.removeItem(markerKey(userId)).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Triggers: sync when the connection comes back and when the app reopens.
// ---------------------------------------------------------------------------

let triggersStarted = false;

export function startQueueTriggers() {
  if (triggersStarted) return;
  triggersStarted = true;
  useNetworkStore.subscribe((state, previous) => {
    const online = state.connected && !state.simulateOffline;
    const wasOnline = previous.connected && !previous.simulateOffline;
    // Back online: sync now instead of waiting out the retry delay.
    if (online && !wasOnline) useQueueStore.getState().kick(true);
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') useQueueStore.getState().kick(true);
  });
}
