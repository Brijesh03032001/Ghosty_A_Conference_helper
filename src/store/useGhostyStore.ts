/**
 * App-wide data (Zustand). Screens read from here instead of passing data
 * down through props, and every change is written to Supabase.
 *
 * Contacts are kept twice: `contactRecords` holds what is stored in Postgres,
 * and `contacts` adds what the device derives from it (live aged score, due
 * label, initials). `contacts` is rebuilt whenever records or captures change,
 * and by `refreshAging()` when the app returns to the foreground.
 */

import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';

import { analyzeCapture, draftFollowUps, planEvent } from '../services/ai';
import * as db from '../services/db';
import { calculateConnectionValue } from '../services/scoring';
import {
  Capture,
  CaptureAnalysis,
  CaptureSource,
  CompanyTier,
  Contact,
  ContactInput,
  DraftMessages,
  DraftType,
  FollowUp,
  GhostyEvent,
  IntentTag,
  Seniority,
  UserProfile
} from '../types';

const EMPTY_DRAFTS: DraftMessages = { linkedin: '', email: '', coverLetter: '' };

export interface NewEventInput {
  title: string;
  location: string;
  startsOn: string | null;
  timeLabel: string;
  homepageUrl: string;
  exhibitorUrl: string;
  notes: string;
}

export interface SaveCaptureInput {
  source: CaptureSource;
  transcript: string;
  /** The AI's analysis, including any fields the user corrected in review. */
  analysis: CaptureAnalysis;
  eventId: string | null;
  company: string;
  /** Attach the capture to someone already in the network instead of creating a contact. */
  attachToContactId: string | null;
  /**
   * Fixed row ids for a capture coming from the offline queue. Saving again
   * with the same ids updates the same rows, so a retried sync never
   * duplicates a contact or a conversation.
   */
  ids?: { contactId: string; captureId: string };
}

/** A row change pushed by Supabase Realtime (another device, or this one's own write). */
export type RemoteChange =
  | { table: 'profiles'; type: 'INSERT' | 'UPDATE'; row: db.ProfileRow }
  | { table: 'events'; type: 'INSERT' | 'UPDATE'; row: db.EventRow }
  | { table: 'contacts'; type: 'INSERT' | 'UPDATE'; row: db.ContactRow }
  | { table: 'follow_ups'; type: 'INSERT' | 'UPDATE'; row: db.FollowUpRow }
  | { table: 'captures'; type: 'INSERT' | 'UPDATE'; row: db.CaptureRow }
  | { table: 'profiles' | 'events' | 'contacts' | 'follow_ups' | 'captures'; type: 'DELETE'; id: string };

export interface ContactEdits {
  name: string;
  role: string;
  company: string;
  email: string;
  linkedin: string;
  followUpDate: string | null;
  intentTag: IntentTag;
}

interface GhostyState {
  phase: 'idle' | 'loading' | 'ready' | 'error';
  loadError: string | null;
  userId: string | null;
  profile: UserProfile | null;
  events: GhostyEvent[];
  contactRecords: ContactInput[];
  /** Contacts with live, aged scores. Read this one in the UI. */
  contacts: Contact[];
  /** Follow-up drafts keyed by contact id. */
  followUps: Record<string, FollowUp>;
  captures: Capture[];

  load: (userId: string) => Promise<void>;
  /** Reload everything in the background (no loading screen), e.g. after live sync reconnects. */
  refresh: () => Promise<void>;
  /** When the last full load finished (ms since epoch). */
  loadedAt: number;
  /** Apply one change from live sync. Idempotent, so this device's own echoes are harmless. */
  applyRemoteChange: (change: RemoteChange) => void;
  clear: () => void;
  refreshAging: () => void;
  saveProfile: (patch: db.ProfilePatch) => Promise<void>;
  addEvent: (input: NewEventInput) => Promise<{ event: GhostyEvent; warnings: string[] }>;
  removeEvent: (eventId: string) => Promise<void>;
  analyze: (transcript: string, context: { company?: string; eventTitle?: string }) => Promise<CaptureAnalysis>;
  /** `attached` is true when the capture was added to an existing contact. */
  saveCapture: (
    input: SaveCaptureInput
  ) => Promise<{ contact: Contact; draftsError: string | null; attached: boolean }>;
  updateContact: (contactId: string, edits: ContactEdits) => Promise<void>;
  generateDrafts: (contactId: string) => Promise<void>;
  saveDraft: (contactId: string, channel: DraftType, text: string) => Promise<void>;
  markSent: (contactId: string, channel: DraftType) => Promise<void>;
  deleteContact: (contactId: string) => Promise<void>;
}

/** Rebuild live contacts from stored records and captures. */
function derive(records: ContactInput[], captures: Capture[], now = new Date()): Contact[] {
  const lastCapture = new Map<string, string>();
  for (const capture of captures) {
    if (!capture.contactId) continue;
    const previous = lastCapture.get(capture.contactId);
    if (!previous || capture.capturedAt > previous) lastCapture.set(capture.contactId, capture.capturedAt);
  }
  return records.map((record) => db.withDerivedFields(record, lastCapture.get(record.id) ?? null, now));
}

function scoreContact(
  fields: {
    company: string;
    role: string;
    seniority: Seniority;
    companyTier: CompanyTier;
    intentTag: IntentTag;
    contextSnippet: string;
  },
  profile: UserProfile | null,
  scoredAt: string
) {
  return calculateConnectionValue(
    {
      company: fields.company,
      role: fields.role,
      estimatedSeniority: fields.seniority,
      companyTier: fields.companyTier,
      intentTag: fields.intentTag,
      contextSnippet: fields.contextSnippet
    },
    { careerGoal: profile?.careerGoal ?? '', targetRoles: profile?.targetRoles ?? [] },
    scoredAt
  );
}

const initialData = {
  loadedAt: 0,
  phase: 'idle' as const,
  loadError: null,
  userId: null,
  profile: null,
  events: [],
  contactRecords: [],
  contacts: [],
  followUps: {},
  captures: []
};

export const useGhostyStore = create<GhostyState>()((set, get) => {
  /** Replace stored contacts and/or captures and rebuild the live contacts. */
  const commit = (next: { contactRecords?: ContactInput[]; captures?: Capture[] }) => {
    const contactRecords = next.contactRecords ?? get().contactRecords;
    const captures = next.captures ?? get().captures;
    set({ contactRecords, captures, contacts: derive(contactRecords, captures) });
  };

  const findContact = (contactId: string) => {
    const contact = get().contacts.find((item) => item.id === contactId);
    if (!contact) throw new Error('Contact not found.');
    return contact;
  };

  return {
    ...initialData,

    load: async (userId) => {
      set({ phase: 'loading', loadError: null, userId });
      try {
        const [profile, events, contactRecords, followUps, captures] = await Promise.all([
          db.fetchProfile(userId),
          db.fetchEvents(),
          db.fetchContacts(),
          db.fetchFollowUps(),
          db.fetchCaptures()
        ]);
        if (!profile) {
          throw new Error('Your profile row is missing. Has the database migration been applied?');
        }
        set({
          phase: 'ready',
          profile,
          events,
          followUps: Object.fromEntries(followUps.map((followUp) => [followUp.contactId, followUp])),
          loadedAt: Date.now()
        });
        commit({ contactRecords, captures });
      } catch (error) {
        set({ phase: 'error', loadError: error instanceof Error ? error.message : 'Could not load your data.' });
      }
    },

    refresh: async () => {
      const { userId, phase } = get();
      if (!userId || phase !== 'ready') return;
      const [profile, events, contactRecords, followUps, captures] = await Promise.all([
        db.fetchProfile(userId),
        db.fetchEvents(),
        db.fetchContacts(),
        db.fetchFollowUps(),
        db.fetchCaptures()
      ]);
      // Signed out (or switched account) while loading: drop the result.
      if (get().userId !== userId) return;
      set({
        profile: profile ?? get().profile,
        events,
        followUps: Object.fromEntries(followUps.map((followUp) => [followUp.contactId, followUp])),
        loadedAt: Date.now()
      });
      commit({ contactRecords, captures });
    },

    applyRemoteChange: (change) => {
      if (get().phase !== 'ready') return;
      const upsert = <T extends { id: string }>(list: T[], item: T) =>
        list.some((existing) => existing.id === item.id)
          ? list.map((existing) => (existing.id === item.id ? item : existing))
          : [item, ...list];

      if (change.type === 'DELETE') {
        const { id } = change;
        switch (change.table) {
          case 'contacts':
            set((state) => {
              const followUps = { ...state.followUps };
              delete followUps[id];
              return { followUps };
            });
            commit({
              contactRecords: get().contactRecords.filter((record) => record.id !== id),
              captures: get().captures.filter((capture) => capture.contactId !== id)
            });
            return;
          case 'captures':
            commit({ captures: get().captures.filter((capture) => capture.id !== id) });
            return;
          case 'follow_ups':
            set((state) => ({
              followUps: Object.fromEntries(Object.entries(state.followUps).filter(([, followUp]) => followUp.id !== id))
            }));
            return;
          case 'events':
            set((state) => ({ events: state.events.filter((event) => event.id !== id) }));
            commit({
              contactRecords: get().contactRecords.map((record) => (record.eventId === id ? { ...record, eventId: null } : record)),
              captures: get().captures.map((capture) => (capture.eventId === id ? { ...capture, eventId: null } : capture))
            });
            return;
          default:
            return;
        }
      }

      switch (change.table) {
        case 'profiles':
          if (change.row.id === get().userId) set({ profile: db.profileFromRow(change.row) });
          return;
        case 'events': {
          const event = db.eventFromRow(change.row);
          set((state) => ({ events: upsert(state.events, event) }));
          return;
        }
        case 'contacts':
          commit({ contactRecords: upsert(get().contactRecords, db.contactFromRow(change.row)) });
          return;
        case 'captures':
          commit({ captures: upsert(get().captures, db.captureFromRow(change.row)) });
          return;
        case 'follow_ups': {
          const followUp = db.followUpFromRow(change.row);
          set((state) => ({ followUps: { ...state.followUps, [followUp.contactId]: followUp } }));
          return;
        }
      }
    },

    clear: () => set({ ...initialData }),

    refreshAging: () => commit({}),

    saveProfile: async (patch) => {
      const { userId } = get();
      if (!userId) throw new Error('Not signed in.');
      const profile = await db.updateProfile(userId, patch);
      set({ profile });
    },

    addEvent: async (input) => {
      const plan = await planEvent({
        title: input.title,
        location: input.location,
        date: [input.startsOn, input.timeLabel].filter(Boolean).join(' '),
        homepageUrl: input.homepageUrl,
        exhibitorUrl: input.exhibitorUrl,
        notes: input.notes,
        profile: get().profile
      });
      const event = await db.insertEvent({ id: randomUUID(), ...input, companies: plan.companies });
      set((state) => ({ events: [event, ...state.events] }));
      return { event, warnings: plan.warnings };
    },

    removeEvent: async (eventId) => {
      await db.deleteEvent(eventId);
      set((state) => ({ events: state.events.filter((event) => event.id !== eventId) }));
      commit({
        contactRecords: get().contactRecords.map((record) =>
          record.eventId === eventId ? { ...record, eventId: null } : record
        ),
        captures: get().captures.map((capture) => (capture.eventId === eventId ? { ...capture, eventId: null } : capture))
      });
    },

    analyze: (transcript, context) =>
      analyzeCapture({
        transcript,
        profile: get().profile,
        companyHint: context.company,
        eventTitle: context.eventTitle
      }),

    saveCapture: async (input) => {
      const { profile } = get();
      const now = new Date().toISOString();
      const { analysis } = input;
      const existing = input.attachToContactId
        ? get().contactRecords.find((item) => item.id === input.attachToContactId)
        : undefined;

      let record: ContactInput;
      if (existing) {
        // Meeting someone again keeps what's stored, but fills in contact
        // details the record was missing (say, the email from their QR card).
        const extracted = analysis.contact;
        const email = existing.email || extracted.email?.trim() || '';
        const linkedin = existing.linkedin || extracted.linkedin?.trim() || '';
        record =
          email !== existing.email || linkedin !== existing.linkedin
            ? await db.upsertContact({ ...existing, email, linkedin })
            : existing;
      } else {
        const extracted = analysis.contact;
        const fields = {
          company: extracted.company?.trim() || input.company,
          role: extracted.role?.trim() ?? '',
          seniority: extracted.estimatedSeniority,
          companyTier: extracted.companyTier,
          intentTag: extracted.intentTag,
          contextSnippet: extracted.contextSnippet
        };
        const scoring = scoreContact(fields, profile, now);
        record = await db.upsertContact({
          id: input.ids?.contactId ?? randomUUID(),
          eventId: input.eventId,
          name: extracted.name.trim() || 'Unnamed contact',
          email: extracted.email?.trim() ?? '',
          linkedin: extracted.linkedin?.trim() ?? '',
          ...fields,
          keyDetails: extracted.keyDetails,
          uncertainFields: extracted.uncertainFields,
          followUpDate: extracted.followUpDate,
          baseScore: scoring.score,
          valueBreakdown: scoring.valueBreakdown,
          baseCareerValue: scoring.estimatedCareerValue,
          salaryBand: scoring.salaryBand,
          createdAt: now,
          followedUpAt: null
        });
      }

      const capture = await db.upsertCapture({
        id: input.ids?.captureId ?? randomUUID(),
        eventId: input.eventId,
        contactId: record.id,
        company: input.company || record.company,
        source: input.source,
        transcript: input.transcript,
        summary: analysis.summary,
        keyPoints: analysis.keyPoints,
        actionItems: analysis.actionItems,
        capturedAt: now
      });

      commit({
        contactRecords: existing
          ? get().contactRecords.map((item) => (item.id === record.id ? record : item))
          : [record, ...get().contactRecords.filter((item) => item.id !== record.id)],
        captures: [capture, ...get().captures.filter((item) => item.id !== capture.id)]
      });

      // Drafts are generated for new contacts. A failure here doesn't lose the
      // capture: the user can generate drafts later from the follow-up screen.
      let draftsError: string | null = null;
      if (!existing) {
        try {
          await get().generateDrafts(record.id);
        } catch (error) {
          draftsError = error instanceof Error ? error.message : 'Drafts failed.';
        }
      }

      return { contact: findContact(record.id), draftsError, attached: Boolean(existing) };
    },

    updateContact: async (contactId, edits) => {
      const current = get().contactRecords.find((record) => record.id === contactId);
      if (!current) throw new Error('Contact not found.');
      const fields = {
        company: edits.company.trim(),
        role: edits.role.trim(),
        seniority: current.seniority,
        companyTier: current.companyTier,
        intentTag: edits.intentTag,
        contextSnippet: current.contextSnippet
      };
      // Re-score with the corrected details, keeping the original capture time.
      const scoring = scoreContact(fields, get().profile, current.createdAt);
      const saved = await db.upsertContact({
        ...current,
        ...fields,
        name: edits.name.trim() || current.name,
        email: edits.email.trim(),
        linkedin: edits.linkedin.trim(),
        followUpDate: edits.followUpDate,
        // The user has now reviewed every field, so nothing is "unsure" any more.
        uncertainFields: [],
        baseScore: scoring.score,
        valueBreakdown: scoring.valueBreakdown.map((factor) =>
          factor.label === 'Recency Bonus' ? current.valueBreakdown.find((f) => f.label === factor.label) ?? factor : factor
        ),
        baseCareerValue: scoring.estimatedCareerValue,
        salaryBand: scoring.salaryBand
      });
      commit({ contactRecords: get().contactRecords.map((record) => (record.id === contactId ? saved : record)) });
    },

    generateDrafts: async (contactId) => {
      const { captures, profile, followUps } = get();
      const contact = findContact(contactId);
      const notes = captures
        .filter((capture) => capture.contactId === contactId)
        .slice(0, 3)
        .map((capture) => capture.summary || capture.transcript.slice(0, 400))
        .join('\n');
      const drafts = await draftFollowUps(contact, profile, notes);

      const saved = await db.upsertFollowUp({
        id: followUps[contactId]?.id ?? randomUUID(),
        contactId,
        drafts,
        status: followUps[contactId]?.status ?? 'draft',
        sentChannel: followUps[contactId]?.sentChannel ?? null,
        sentAt: followUps[contactId]?.sentAt ?? null
      });
      set((state) => ({ followUps: { ...state.followUps, [contactId]: saved } }));
    },

    saveDraft: async (contactId, channel, text) => {
      const current = get().followUps[contactId];
      const next: FollowUp = current
        ? { ...current, drafts: { ...current.drafts, [channel]: text } }
        : {
            id: randomUUID(),
            contactId,
            drafts: { ...EMPTY_DRAFTS, [channel]: text },
            status: 'draft',
            sentChannel: null,
            sentAt: null
          };
      set((state) => ({ followUps: { ...state.followUps, [contactId]: next } }));
      const saved = await db.upsertFollowUp(next);
      set((state) => ({ followUps: { ...state.followUps, [contactId]: saved } }));
    },

    deleteContact: async (contactId) => {
      await db.deleteContact(contactId);
      set((state) => {
        const followUps = { ...state.followUps };
        delete followUps[contactId];
        return { followUps };
      });
      commit({
        contactRecords: get().contactRecords.filter((record) => record.id !== contactId),
        captures: get().captures.filter((capture) => capture.contactId !== contactId)
      });
    },

    markSent: async (contactId, channel) => {
      const now = new Date().toISOString();
      const current = get().followUps[contactId];
      const next: FollowUp = {
        id: current?.id ?? randomUUID(),
        contactId,
        drafts: current?.drafts ?? EMPTY_DRAFTS,
        status: 'sent',
        sentChannel: channel,
        sentAt: now
      };
      await db.upsertFollowUp(next);
      await db.setContactFollowedUp(contactId, now);
      set((state) => ({ followUps: { ...state.followUps, [contactId]: next } }));
      commit({
        contactRecords: get().contactRecords.map((record) =>
          record.id === contactId ? { ...record, followedUpAt: now } : record
        )
      });
    }
  };
});
