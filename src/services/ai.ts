/**
 * Client for Ghosty's AI, which runs in Supabase Edge Functions (`ai` and
 * `transcribe`) backed by ASU CreateAI. The app never holds an AI key: each
 * call carries the user's Supabase session, which the functions verify.
 */

import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { supabase } from '../lib/supabase';
import { isOnline } from '../offline/useNetworkStore';
import {
  CaptureAnalysis,
  Contact,
  DraftMessages,
  DraftType,
  EventCompany,
  RewriteMode,
  UserProfile
} from '../types';
import { AIError } from './aiErrors';

export { AIError, isRetryable } from './aiErrors';


async function invoke<T>(fn: 'ai' | 'transcribe' | 'scan-card', body: Record<string, unknown>): Promise<T> {
  if (!isOnline()) {
    throw new AIError('offline', 'You’re offline. Ghosty will finish this when you’re back online.');
  }
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (!error) {
    return data as T;
  }

  if (error instanceof FunctionsHttpError) {
    const payload = (await error.context.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null;
    throw new AIError(payload?.error?.code ?? 'server', payload?.error?.message ?? 'The Ghosty server returned an error.');
  }
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    throw new AIError('offline', 'Can’t reach the Ghosty server. Check your connection and try again.');
  }
  throw new AIError('unknown', error.message || 'Something went wrong.');
}

function task<T>(name: string, input: unknown) {
  return invoke<T>('ai', { task: name, input });
}

/** The parts of the user's profile the AI uses to tailor its answers. */
export function profileContext(profile: UserProfile | null) {
  return {
    name: profile?.name ?? '',
    title: profile?.title ?? '',
    school: profile?.school ?? '',
    careerGoal: profile?.careerGoal ?? '',
    targetRoles: profile?.targetRoles ?? [],
    skills: profile?.skills ?? [],
    resumeSummary: profile?.resumeSummary ?? ''
  };
}

function localToday() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function analyzeCapture(args: {
  transcript: string;
  profile: UserProfile | null;
  companyHint?: string;
  eventTitle?: string;
}) {
  return task<CaptureAnalysis>('analyze_capture', {
    transcript: args.transcript,
    today: localToday(),
    profile: profileContext(args.profile),
    companyHint: args.companyHint ?? '',
    eventTitle: args.eventTitle ?? ''
  });
}

export function draftFollowUps(contact: Contact, profile: UserProfile | null, conversationNotes = '') {
  return task<DraftMessages>('draft_followups', {
    contact: {
      name: contact.name,
      role: contact.role,
      company: contact.company,
      intentTag: contact.intentTag,
      contextSnippet: contact.contextSnippet,
      keyDetails: contact.keyDetails
    },
    sender: profileContext(profile),
    conversationNotes
  });
}

export async function rewriteDraft(args: {
  draft: string;
  mode: RewriteMode;
  channel: DraftType;
  contact: Contact;
  profile: UserProfile | null;
}) {
  const result = await task<{ text: string }>('rewrite_draft', {
    draft: args.draft,
    mode: args.mode,
    channel: args.channel,
    contactName: args.contact.name,
    company: args.contact.company,
    sender: profileContext(args.profile)
  });
  return result.text;
}

export function planEvent(args: {
  title: string;
  location: string;
  date: string;
  homepageUrl: string;
  exhibitorUrl: string;
  notes: string;
  profile: UserProfile | null;
}) {
  return task<{ companies: EventCompany[]; sourcesRead: string[]; warnings: string[] }>('plan_event', {
    ...args,
    profile: profileContext(args.profile)
  });
}

export interface AskResult {
  /** A direct answer naming the people, or '' when nobody fits. */
  answer: string;
  results: Array<{ contactId: string; reason: string; suggestedAsk: string; matchedBy: 'keywords' | 'meaning' | 'both' }>;
  stats: { contacts: number; reindexed: number; candidates: number; retrievalMs: number; totalMs: number };
}

/**
 * Ask Ghosty: the server searches the user's own contacts (hybrid embedding +
 * keyword search over an index it keeps current) and answers from the best
 * matches. The app sends only the question.
 */
export function askNetwork(query: string) {
  return task<AskResult>('ask_network', { query });
}

/** Longest side the card photo is sent at; matches the card eval (evals/cards). */
const CARD_MAX_WIDTH = 1280;
const CARD_JPEG_QUALITY = 0.7;

export interface CardReading {
  contact: { name: string; title: string; company: string; email: string; phone: string; url: string; note: string };
  uncertainFields: string[];
}

/** Read a business-card photo into contact fields. The photo is not stored. */
export async function scanCard(photo: { uri: string; width: number }): Promise<CardReading> {
  let context = ImageManipulator.manipulate(photo.uri);
  if (photo.width > CARD_MAX_WIDTH) context = context.resize({ width: CARD_MAX_WIDTH });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: CARD_JPEG_QUALITY, format: SaveFormat.JPEG, base64: true });
  if (!saved.base64) throw new AIError('bad_image', 'Could not read that photo. Try another.');
  return invoke<CardReading>('scan-card', { imageBase64: saved.base64, mimeType: 'image/jpeg' });
}

/** Transcribe one saved audio file with Whisper. The file is left in place. */
export async function transcribeFile(uri: string): Promise<string> {
  const audioBase64 = await new File(uri).base64();
  try {
    const { text } = await invoke<{ text: string }>('transcribe', { audioBase64 });
    return text;
  } catch (error) {
    // Silence is a valid outcome for one chunk of a longer memo.
    if (error instanceof AIError && error.code === 'no_speech') return '';
    throw error;
  }
}
