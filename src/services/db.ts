/**
 * Data access for Ghosty's Supabase tables. Row-Level Security limits every
 * query to the signed-in user's own rows, so no user filter is needed here.
 * Rows use snake_case in Postgres and camelCase in the app.
 */

import { supabase } from '../lib/supabase';
import { agedScore, agedValue, computeAging } from './aging';
import {
  Capture,
  Contact,
  ContactInput,
  DraftType,
  EventCompany,
  FollowUp,
  GhostyEvent,
  ScoreFactor,
  SalaryBand,
  UserProfile
} from '../types';

type Result<T> = { data: T | null; error: { message: string } | null };

/** Unwrap a query that must return data. */
function check<T>(result: Result<T>): T {
  if (result.error) {
    throw new Error(result.error.message);
  }
  if (result.data === null) {
    throw new Error('The database returned no data. Check that the migration has been applied.');
  }
  return result.data;
}

/** Unwrap a query whose data may legitimately be empty. */
function checkMaybe<T>(result: Result<T>): T | null {
  if (result.error) {
    throw new Error(result.error.message);
  }
  return result.data;
}

/** Unwrap a write that returns no rows. */
function checkOk(result: { error: { message: string } | null }): void {
  if (result.error) {
    throw new Error(result.error.message);
  }
}

// ---------------------------------------------------------------------------
// profiles
// ---------------------------------------------------------------------------

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  title: string;
  school: string;
  linkedin: string;
  bio: string;
  career_goal: string;
  graduation: string;
  resume_summary: string;
  account_role: 'student' | 'recruiter';
  skills: string[];
  target_roles: string[];
  links: Array<{ label: string; value: string }>;
  onboarded_at: string | null;
}

export function profileFromRow(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.full_name,
    title: row.title,
    school: row.school,
    linkedin: row.linkedin,
    bio: row.bio,
    careerGoal: row.career_goal,
    graduation: row.graduation,
    resumeSummary: row.resume_summary,
    accountRole: row.account_role,
    skills: row.skills ?? [],
    targetRoles: row.target_roles ?? [],
    links: Array.isArray(row.links) ? row.links : [],
    onboardedAt: row.onboarded_at
  };
}

export type ProfilePatch = Partial<Omit<UserProfile, 'id' | 'email'>>;

function profilePatchToRow(patch: ProfilePatch): Partial<ProfileRow> {
  const row: Partial<ProfileRow> = {};
  if (patch.name !== undefined) row.full_name = patch.name;
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.school !== undefined) row.school = patch.school;
  if (patch.linkedin !== undefined) row.linkedin = patch.linkedin;
  if (patch.bio !== undefined) row.bio = patch.bio;
  if (patch.careerGoal !== undefined) row.career_goal = patch.careerGoal;
  if (patch.graduation !== undefined) row.graduation = patch.graduation;
  if (patch.resumeSummary !== undefined) row.resume_summary = patch.resumeSummary;
  if (patch.accountRole !== undefined) row.account_role = patch.accountRole;
  if (patch.skills !== undefined) row.skills = patch.skills;
  if (patch.targetRoles !== undefined) row.target_roles = patch.targetRoles;
  if (patch.links !== undefined) row.links = patch.links;
  if (patch.onboardedAt !== undefined) row.onboarded_at = patch.onboardedAt;
  return row;
}

export async function fetchProfile(userId: string): Promise<UserProfile | null> {
  const row = checkMaybe(await supabase.from('profiles').select('*').eq('id', userId).maybeSingle<ProfileRow>());
  return row ? profileFromRow(row) : null;
}

export async function updateProfile(userId: string, patch: ProfilePatch): Promise<UserProfile> {
  const row = check(
    await supabase.from('profiles').update(profilePatchToRow(patch)).eq('id', userId).select('*').single<ProfileRow>()
  );
  return profileFromRow(row);
}

// ---------------------------------------------------------------------------
// events
// ---------------------------------------------------------------------------

export interface EventRow {
  id: string;
  title: string;
  location: string;
  starts_on: string | null;
  time_label: string;
  homepage_url: string;
  exhibitor_url: string;
  notes: string;
  companies: EventCompany[];
  created_at: string;
}

export function eventFromRow(row: EventRow): GhostyEvent {
  return {
    id: row.id,
    title: row.title,
    location: row.location,
    startsOn: row.starts_on,
    timeLabel: row.time_label,
    homepageUrl: row.homepage_url,
    exhibitorUrl: row.exhibitor_url,
    notes: row.notes,
    companies: Array.isArray(row.companies) ? row.companies : [],
    createdAt: row.created_at
  };
}

export async function fetchEvents(): Promise<GhostyEvent[]> {
  const rows = check(
    await supabase.from('events').select('*').order('starts_on', { ascending: false, nullsFirst: false }).returns<EventRow[]>()
  );
  return rows.map(eventFromRow);
}

export async function insertEvent(event: Omit<GhostyEvent, 'createdAt'>): Promise<GhostyEvent> {
  const row = check(
    await supabase
      .from('events')
      .insert({
        id: event.id,
        title: event.title,
        location: event.location,
        starts_on: event.startsOn,
        time_label: event.timeLabel,
        homepage_url: event.homepageUrl,
        exhibitor_url: event.exhibitorUrl,
        notes: event.notes,
        companies: event.companies
      })
      .select('*')
      .single<EventRow>()
  );
  return eventFromRow(row);
}

export async function deleteEvent(eventId: string): Promise<void> {
  checkOk(await supabase.from('events').delete().eq('id', eventId));
}

// ---------------------------------------------------------------------------
// contacts
// ---------------------------------------------------------------------------

export interface ContactRow {
  id: string;
  event_id: string | null;
  name: string;
  company: string;
  role: string;
  email: string;
  linkedin: string;
  intent_tag: Contact['intentTag'];
  seniority: Contact['seniority'];
  company_tier: Contact['companyTier'];
  context_snippet: string;
  key_details: string[];
  uncertain_fields: string[];
  follow_up_date: string | null;
  value_score: number | string;
  value_breakdown: ScoreFactor[];
  estimated_career_value: number;
  salary_band: SalaryBand | null;
  followed_up_at: string | null;
  created_at: string;
}

export function contactFromRow(row: ContactRow): ContactInput {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    company: row.company,
    role: row.role,
    email: row.email,
    linkedin: row.linkedin,
    intentTag: row.intent_tag,
    seniority: row.seniority,
    companyTier: row.company_tier,
    contextSnippet: row.context_snippet,
    keyDetails: row.key_details ?? [],
    uncertainFields: row.uncertain_fields ?? [],
    followUpDate: row.follow_up_date,
    baseScore: Number(row.value_score),
    valueBreakdown: Array.isArray(row.value_breakdown) ? row.value_breakdown : [],
    baseCareerValue: row.estimated_career_value,
    salaryBand: row.salary_band,
    createdAt: row.created_at,
    followedUpAt: row.followed_up_at
  };
}

function contactToRow(contact: ContactInput): ContactRow {
  return {
    id: contact.id,
    event_id: contact.eventId,
    name: contact.name,
    company: contact.company,
    role: contact.role,
    email: contact.email,
    linkedin: contact.linkedin,
    intent_tag: contact.intentTag,
    seniority: contact.seniority,
    company_tier: contact.companyTier,
    context_snippet: contact.contextSnippet,
    key_details: contact.keyDetails,
    uncertain_fields: contact.uncertainFields,
    follow_up_date: contact.followUpDate,
    value_score: contact.baseScore,
    value_breakdown: contact.valueBreakdown,
    estimated_career_value: contact.baseCareerValue,
    salary_band: contact.salaryBand,
    followed_up_at: contact.followedUpAt,
    created_at: contact.createdAt
  };
}

/**
 * Add the fields the UI derives from a contact: initials, due label, urgency,
 * and the live score and value after relationship aging.
 */
export function withDerivedFields(contact: ContactInput, lastCaptureAt: string | null = null, now = new Date()): Contact {
  const parts = contact.name.split(/\s+/).filter(Boolean);
  const initials = `${parts[0]?.[0] ?? '?'}${parts[1]?.[0] ?? ''}`.toUpperCase();
  const aging = computeAging({ createdAt: contact.createdAt, followedUpAt: contact.followedUpAt, lastCaptureAt }, now);
  const live = {
    ...contact,
    initials,
    valueScore: agedScore(contact.baseScore, aging),
    estimatedCareerValue: agedValue(contact.baseCareerValue, aging),
    lastActionAt: aging.lastActionAt,
    agingWeeks: aging.weeks
  };

  if (contact.followedUpAt) {
    return { ...live, dueLabel: 'Followed up', urgency: 'later' };
  }

  const due = followUpDueDate(contact);
  const days = Math.round((due.getTime() - startOfDay(now).getTime()) / 86_400_000);

  if (days < 0) {
    return { ...live, dueLabel: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, urgency: 'overdue' };
  }
  if (days === 0) return { ...live, dueLabel: 'Due today', urgency: 'today' };
  if (days === 1) return { ...live, dueLabel: 'Due tomorrow', urgency: 'soon' };
  return { ...live, dueLabel: `Due in ${days} days`, urgency: days <= 3 ? 'soon' : 'later' };
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The (local) day a follow-up is due: the date the person asked for, or,
 * without one, 48 hours after meeting them. Due labels and reminders both use it.
 */
export function followUpDueDate(contact: Pick<ContactInput, 'followUpDate' | 'createdAt'>): Date {
  return contact.followUpDate
    ? startOfDay(new Date(`${contact.followUpDate}T00:00:00`))
    : startOfDay(new Date(new Date(contact.createdAt).getTime() + 2 * 86_400_000));
}

export async function fetchContacts(): Promise<ContactInput[]> {
  const rows = check(
    await supabase.from('contacts').select('*').order('created_at', { ascending: false }).returns<ContactRow[]>()
  );
  return rows.map(contactFromRow);
}

/** Insert or update a contact by id, so a retried save never duplicates it. */
export async function upsertContact(contact: ContactInput): Promise<ContactInput> {
  const row = check(
    await supabase.from('contacts').upsert(contactToRow(contact)).select('*').single<ContactRow>()
  );
  return contactFromRow(row);
}

/**
 * Delete a contact along with its conversation notes. Its follow-up drafts go
 * with it through the foreign key's ON DELETE CASCADE.
 */
export async function deleteContact(contactId: string): Promise<void> {
  checkOk(await supabase.from('captures').delete().eq('contact_id', contactId));
  checkOk(await supabase.from('contacts').delete().eq('id', contactId));
}

export async function setContactFollowedUp(contactId: string, followedUpAt: string | null): Promise<void> {
  checkOk(await supabase.from('contacts').update({ followed_up_at: followedUpAt }).eq('id', contactId));
}

// ---------------------------------------------------------------------------
// follow_ups
// ---------------------------------------------------------------------------

export interface FollowUpRow {
  id: string;
  contact_id: string;
  linkedin_draft: string;
  email_draft: string;
  cover_letter_draft: string;
  status: FollowUp['status'];
  sent_channel: DraftType | null;
  sent_at: string | null;
}

export function followUpFromRow(row: FollowUpRow): FollowUp {
  return {
    id: row.id,
    contactId: row.contact_id,
    drafts: { linkedin: row.linkedin_draft, email: row.email_draft, coverLetter: row.cover_letter_draft },
    status: row.status,
    sentChannel: row.sent_channel,
    sentAt: row.sent_at
  };
}

export async function fetchFollowUps(): Promise<FollowUp[]> {
  const rows = check(await supabase.from('follow_ups').select('*').returns<FollowUpRow[]>());
  return rows.map(followUpFromRow);
}

/** One follow-up row per contact; upserting on contact_id keeps it that way. */
export async function upsertFollowUp(followUp: FollowUp): Promise<FollowUp> {
  const row = check(
    await supabase
      .from('follow_ups')
      .upsert(
        {
          id: followUp.id,
          contact_id: followUp.contactId,
          linkedin_draft: followUp.drafts.linkedin,
          email_draft: followUp.drafts.email,
          cover_letter_draft: followUp.drafts.coverLetter,
          status: followUp.status,
          sent_channel: followUp.sentChannel,
          sent_at: followUp.sentAt
        },
        { onConflict: 'contact_id' }
      )
      .select('*')
      .single<FollowUpRow>()
  );
  return followUpFromRow(row);
}

// ---------------------------------------------------------------------------
// captures
// ---------------------------------------------------------------------------

export interface CaptureRow {
  id: string;
  event_id: string | null;
  contact_id: string | null;
  company: string;
  source: Capture['source'];
  transcript: string;
  summary: string;
  key_points: string[];
  action_items: string[];
  captured_at: string;
}

export function captureFromRow(row: CaptureRow): Capture {
  return {
    id: row.id,
    eventId: row.event_id,
    contactId: row.contact_id,
    company: row.company,
    source: row.source,
    transcript: row.transcript,
    summary: row.summary,
    keyPoints: row.key_points ?? [],
    actionItems: row.action_items ?? [],
    capturedAt: row.captured_at
  };
}

export async function fetchCaptures(): Promise<Capture[]> {
  const rows = check(
    await supabase.from('captures').select('*').order('captured_at', { ascending: false }).returns<CaptureRow[]>()
  );
  return rows.map(captureFromRow);
}

export async function upsertCapture(capture: Capture): Promise<Capture> {
  const row = check(
    await supabase
      .from('captures')
      .upsert({
        id: capture.id,
        event_id: capture.eventId,
        contact_id: capture.contactId,
        company: capture.company,
        source: capture.source,
        transcript: capture.transcript,
        summary: capture.summary,
        key_points: capture.keyPoints,
        action_items: capture.actionItems,
        captured_at: capture.capturedAt
      })
      .select('*')
      .single<CaptureRow>()
  );
  return captureFromRow(row);
}
