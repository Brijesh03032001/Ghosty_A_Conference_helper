/**
 * One shared voice recorder for the whole app (Zustand + expo-av).
 *
 * - Shared: the microphone state lives here, so every screen shows the same
 *   live "Recording" indicator and a quick capture keeps going while the user
 *   switches tabs.
 * - Chunked: a memo is recorded in 15-second chunks. Each finished chunk is
 *   moved into durable storage straight away and, when online, transcribed
 *   while the user is still talking (the live transcript). If the app is
 *   killed mid-memo, at most the current chunk is lost and the rest is
 *   recovered on the next launch.
 * - Lifecycle-safe: going to the background finishes the current chunk and
 *   pauses (iOS stops apps recording in the background), so nothing is lost;
 *   the user can resume or finish when they return. Microphone access being
 *   denied, or revoked while paused, is reported with a way to fix it.
 * - Quick capture (two taps) hands the finished memo to the offline queue,
 *   which transcribes, analyses and saves it whenever there's a connection.
 */

import { Audio } from 'expo-av';
import { randomUUID } from 'expo-crypto';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { reportError } from '../lib/monitoring';
import { deleteCaptureFiles, keepChunk } from '../offline/files';
import { isOnline } from '../offline/useNetworkStore';
import { transcribeFile } from '../services/ai';
import { QueueChunk, saveRecordingMarker, useQueueStore } from './useQueueStore';

export type VoiceStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'stopping';
export type RecordingOwner = 'quick' | 'booth';

export const MAX_RECORDING_SECONDS = 120;
export const CHUNK_SECONDS = 15;
/** Give up if the microphone hasn't started within this long. */
const START_TIMEOUT_MS = 10_000;
/** How long finishing waits for live transcripts already in flight. */
const LIVE_SETTLE_MS = 8_000;

const BAR_COUNT = 13;
export const QUIET_BARS = Array.from({ length: BAR_COUNT }, () => 12);

const RECORDING_OPTIONS: Audio.RecordingOptions = {
  isMeteringEnabled: true,
  android: {
    extension: '.m4a',
    outputFormat: Audio.AndroidOutputFormat.MPEG_4,
    audioEncoder: Audio.AndroidAudioEncoder.AAC,
    sampleRate: 22050,
    numberOfChannels: 1,
    bitRate: 64000
  },
  ios: {
    extension: '.m4a',
    outputFormat: Audio.IOSOutputFormat.MPEG4AAC,
    audioQuality: Audio.IOSAudioQuality.MEDIUM,
    sampleRate: 22050,
    numberOfChannels: 1,
    bitRate: 64000
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 64000
  }
};

export interface RecordingSession {
  /** Becomes the queue item id and the capture row id. */
  id: string;
  owner: RecordingOwner;
  label: string;
  eventId: string | null;
  company: string;
  chunks: QueueChunk[];
  startedAt: string;
}

function devLog(message: string) {
  if (__DEV__) console.log(`[recorder] ${message}`);
}

class StartTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new StartTimeout()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/** Map a metering level in dBFS (about -60 to 0) to a bar height of 12-92. */
function levelToBar(db: number | undefined) {
  if (db === undefined || !Number.isFinite(db)) return 12;
  const normalized = Math.min(1, Math.max(0, (db + 60) / 60));
  return Math.round(12 + normalized * 80);
}

// Live objects kept outside the store because they aren't data.
let activeRecording: Audio.Recording | null = null;
let chunkDurationMs = 0;
let secondsBeforeChunk = 0;
let rotating = false;
const liveJobs = new Set<Promise<void>>();
// Called when a booth recording hits the time limit, so its screen can process it.
let boothAutoStop: ((session: RecordingSession | null) => void) | null = null;

export function setBoothAutoStopHandler(handler: ((session: RecordingSession | null) => void) | null) {
  boothAutoStop = handler;
}

interface RecorderState {
  status: VoiceStatus;
  owner: RecordingOwner | null;
  label: string;
  elapsed: number;
  waveform: number[];
  error: string | null;
  /** True when the error can be fixed in the phone's Settings. */
  errorNeedsSettings: boolean;
  pausedReason: 'background' | null;
  session: RecordingSession | null;
  liveTranscript: string;
  quickEventId: string | null;
  /** The queue item the last quick capture became; the Capture screen follows it. */
  trackedItemId: string | null;

  start: (owner: RecordingOwner, label: string, context: { eventId: string | null; company: string }) => Promise<boolean>;
  pause: (reason: 'background') => Promise<void>;
  resume: () => Promise<boolean>;
  finish: () => Promise<RecordingSession | null>;
  cancel: () => Promise<void>;
  clearError: () => void;
  setQuickEvent: (eventId: string | null) => void;
  stopQuickCapture: () => Promise<void>;
  trackItem: (id: string | null) => void;
}

export const useRecorderStore = create<RecorderState>()((set, get) => {
  const fail = (message: string, needsSettings = false) =>
    set({ error: message, errorNeedsSettings: needsSettings });

  /** Start recording one chunk. Resolves false if the microphone couldn't start. */
  const startChunk = async (): Promise<boolean> => {
    const began = Date.now();
    let recording: Audio.Recording | null = null;
    let abandoned = false;
    try {
      const permission = await Audio.requestPermissionsAsync();
      devLog(`permission ${permission.status} after ${Date.now() - began}ms`);
      if (!permission.granted) {
        fail('Microphone access is off for Ghosty. Turn it on in Settings, or type a note instead.', true);
        return false;
      }

      // Preparing the audio session can hang (for example while the OS is
      // still asking for microphone access), so don't wait forever.
      const prepared = (async () => {
        await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
        const next = new Audio.Recording();
        recording = next;
        await next.prepareToRecordAsync(RECORDING_OPTIONS);
        next.setProgressUpdateInterval(150);
        next.setOnRecordingStatusUpdate((update) => {
          if (abandoned || next !== activeRecording || !update.isRecording) return;
          chunkDurationMs = update.durationMillis;
          const seconds = secondsBeforeChunk + Math.floor(update.durationMillis / 1000);
          set((state) => ({ elapsed: seconds, waveform: [...state.waveform.slice(1), levelToBar(update.metering)] }));
          if (seconds >= MAX_RECORDING_SECONDS && get().status === 'recording') {
            if (get().owner === 'quick') {
              get().stopQuickCapture();
            } else {
              get().finish().then((session) => boothAutoStop?.(session));
            }
          } else if (update.durationMillis >= CHUNK_SECONDS * 1000 && !rotating && get().status === 'recording') {
            rotate();
          }
        });
        await next.startAsync();
        devLog(`recording after ${Date.now() - began}ms`);
        return next;
      })();

      // If we gave up waiting, release the microphone once it finally starts.
      prepared.then(
        (late) => {
          if (abandoned) late.stopAndUnloadAsync().catch(() => undefined);
        },
        () => undefined
      );

      activeRecording = await withTimeout(prepared, START_TIMEOUT_MS);
      chunkDurationMs = 0;
      set({ status: 'recording', pausedReason: null });
      return true;
    } catch (error) {
      abandoned = true;
      activeRecording = null;
      (recording as Audio.Recording | null)?.stopAndUnloadAsync().catch(() => undefined);
      devLog(`start failed after ${Date.now() - began}ms: ${String(error)}`);
      if (!(error instanceof StartTimeout)) reportError(error, { area: 'recorder', step: 'start' });
      fail(
        error instanceof StartTimeout
          ? 'The microphone didn’t start. Check that Ghosty has microphone access, then try again.'
          : 'The microphone could not start. Close other apps using it and try again.',
        error instanceof StartTimeout
      );
      return false;
    }
  };

  /** Stop the current chunk, move it to durable storage and transcribe it live. */
  const finalizeChunk = async () => {
    const recording = activeRecording;
    const session = get().session;
    activeRecording = null;
    if (!recording || !session) return;
    try {
      await recording.stopAndUnloadAsync();
    } catch {
      // Already stopped (e.g. by the OS); the file is still usable.
    }
    const tempUri = recording.getURI();
    secondsBeforeChunk += Math.round(chunkDurationMs / 1000);
    chunkDurationMs = 0;
    if (!tempUri) return;
    try {
      const index = session.chunks.length;
      const uri = keepChunk(tempUri, session.id, index);
      const updated: RecordingSession = { ...session, chunks: [...session.chunks, { uri, transcript: null }] };
      set({ session: updated });
      saveRecordingMarker({
        id: updated.id,
        eventId: updated.eventId,
        company: updated.company,
        chunks: updated.chunks,
        startedAt: updated.startedAt
      });
      devLog(`chunk ${index} saved (${secondsBeforeChunk}s recorded so far)`);
      transcribeLive(updated.id, index, uri);
    } catch (error) {
      devLog(`could not keep chunk: ${String(error)}`);
      reportError(error, { area: 'recorder', step: 'keep_chunk' });
    }
  };

  /** Transcribe a finished chunk while the user keeps talking (best effort). */
  const transcribeLive = (sessionId: string, index: number, uri: string) => {
    if (!isOnline()) return;
    const job = (async () => {
      try {
        const text = await transcribeFile(uri);
        devLog(`chunk ${index} transcribed live (${text.length} chars)`);
        const session = get().session;
        if (session?.id === sessionId) {
          const chunks = session.chunks.map((chunk, position) => (position === index ? { ...chunk, transcript: text } : chunk));
          set({
            session: { ...session, chunks },
            liveTranscript: chunks.map((chunk) => chunk.transcript ?? '').filter(Boolean).join(' ')
          });
        }
      } catch (error) {
        // The queue transcribes it later.
        devLog(`chunk ${index} live transcription failed: ${String(error)}`);
      }
    })();
    liveJobs.add(job);
    job.finally(() => liveJobs.delete(job));
  };

  const rotate = async () => {
    rotating = true;
    try {
      await finalizeChunk();
      if (get().session && get().status === 'recording') {
        const ok = await startChunk();
        if (!ok) set({ status: 'paused', pausedReason: null });
      }
    } finally {
      rotating = false;
    }
  };

  const resetRecorder = () => {
    activeRecording = null;
    secondsBeforeChunk = 0;
    chunkDurationMs = 0;
    set({
      status: 'idle',
      owner: null,
      label: '',
      elapsed: 0,
      waveform: QUIET_BARS,
      session: null,
      liveTranscript: '',
      pausedReason: null
    });
  };

  return {
    status: 'idle',
    owner: null,
    label: '',
    elapsed: 0,
    waveform: QUIET_BARS,
    error: null,
    errorNeedsSettings: false,
    pausedReason: null,
    session: null,
    liveTranscript: '',
    quickEventId: null,
    trackedItemId: null,

    start: async (owner, label, context) => {
      if (get().status !== 'idle' || activeRecording) return false;
      if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
        fail('Voice notes need the Ghosty iOS or Android app. Type a note instead.');
        return false;
      }
      secondsBeforeChunk = 0;
      set({
        status: 'starting',
        owner,
        label,
        error: null,
        errorNeedsSettings: false,
        elapsed: 0,
        waveform: QUIET_BARS,
        liveTranscript: '',
        session: {
          id: randomUUID(),
          owner,
          label,
          eventId: context.eventId,
          company: context.company,
          chunks: [],
          startedAt: new Date().toISOString()
        }
      });
      const ok = await startChunk();
      if (!ok) resetRecorder();
      return ok;
    },

    pause: async (reason) => {
      if (get().status !== 'recording') return;
      set({ status: 'stopping' });
      await finalizeChunk();
      set({ status: 'paused', pausedReason: reason, waveform: QUIET_BARS });
      devLog(`paused (${reason ?? 'user'})`);
    },

    resume: async () => {
      if (get().status !== 'paused' || !get().session) return false;
      set({ status: 'starting', error: null, errorNeedsSettings: false });
      const ok = await startChunk();
      if (!ok) set({ status: 'paused' });
      return ok;
    },

    finish: async () => {
      const session = get().session;
      if (!session) {
        resetRecorder();
        return null;
      }
      set({ status: 'stopping' });
      if (activeRecording) await finalizeChunk();
      try {
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
      } catch {
        // ignore
      }
      // Give live transcriptions already running a moment to land.
      if (liveJobs.size) {
        await Promise.race([Promise.allSettled([...liveJobs]), new Promise((resolve) => setTimeout(resolve, LIVE_SETTLE_MS))]);
      }
      const finished = get().session ?? session;
      resetRecorder();
      return finished.chunks.length ? finished : null;
    },

    cancel: async () => {
      const session = get().session;
      const recording = activeRecording;
      activeRecording = null;
      if (recording) await recording.stopAndUnloadAsync().catch(() => undefined);
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
      if (session) deleteCaptureFiles(session.id);
      await saveRecordingMarker(null);
      resetRecorder();
    },

    clearError: () => set({ error: null, errorNeedsSettings: false }),

    setQuickEvent: (eventId) => set({ quickEventId: eventId }),

    stopQuickCapture: async () => {
      const session = await get().finish();
      if (!session) {
        await saveRecordingMarker(null);
        fail('Nothing was recorded. Try again.');
        return;
      }
      const item = await useQueueStore.getState().enqueue({
        id: session.id,
        source: 'voice',
        eventId: session.eventId,
        company: session.company,
        chunks: session.chunks
      });
      await saveRecordingMarker(null);
      set({ trackedItemId: item.id });
    },

    trackItem: (id) => set({ trackedItemId: id })
  };
});

// iOS stops apps from recording in the background, so finish the current
// chunk (nothing is lost) and pause. On return, check the microphone is still
// allowed: it may have been switched off in Settings meanwhile.
AppState.addEventListener('change', (state) => {
  const recorder = useRecorderStore.getState();
  if (state === 'background' && recorder.status === 'recording') {
    recorder.pause('background');
  }
  if (state === 'active' && recorder.status === 'paused') {
    Audio.getPermissionsAsync()
      .then((permission) => {
        if (!permission.granted) {
          useRecorderStore.setState({
            error:
              'Microphone access was turned off. What you recorded so far is saved; tap Finish to keep it, or turn access back on in Settings to continue.',
            errorNeedsSettings: true
          });
        }
      })
      .catch(() => undefined);
  }
});

export function formatElapsed(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}
