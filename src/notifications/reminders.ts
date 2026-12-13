/**
 * Follow-up reminders: local notifications scheduled on the phone, so they
 * work offline and need no push server.
 *
 * - Each pending follow-up gets one reminder at 9 AM on its due day (the same
 *   due day the app shows: the date the person asked for, or 48 hours after
 *   meeting them). Tapping it opens that contact's drafts.
 * - Follow-ups that are already due or overdue are rolled into one daily
 *   nudge instead of a notification each, which opens the Follow Up tab.
 *
 * The schedule is re-planned whenever contacts or drafts change. Planning is a
 * pure function (planReminders); syncing only changes the notifications whose
 * time or text changed. iOS keeps at most 64 pending notifications, so the
 * earliest MAX_SCHEDULED are kept.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { create } from 'zustand';

import { breadcrumb, reportError } from '../lib/monitoring';
import { followUpDueDate } from '../services/db';
import { Contact, FollowUp } from '../types';

export const REMINDER_HOUR = 9;
export const ID_PREFIX = 'ghosty-followup-';
export const DIGEST_ID = `${ID_PREFIX}digest`;
const MAX_SCHEDULED = 60;
const SETTINGS_KEY = 'ghosty.reminders.v1';

export interface PlannedReminder {
  id: string;
  /** Contact to open when tapped; null for the daily nudge (opens Follow Up). */
  contactId: string | null;
  title: string;
  body: string;
  date: Date;
}

export interface ReminderData {
  contactId?: string;
  screen?: 'FollowUp';
  signature?: string;
  [key: string]: unknown;
}

function firstName(contact: Contact) {
  return contact.name.split(/\s+/)[0] || contact.name;
}

function atHour(day: Date, hour: number) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, 0);
}

function listNames(names: string[]) {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** Which reminders should be pending right now. Pure, so it is unit-tested. */
export function planReminders(
  contacts: Contact[],
  followUps: Record<string, FollowUp>,
  now: Date,
  hour = REMINDER_HOUR
): PlannedReminder[] {
  const pending = contacts.filter((contact) => {
    const followUp = followUps[contact.id];
    return !contact.followedUpAt && followUp?.status !== 'sent' && followUp?.status !== 'skipped';
  });

  const upcoming: PlannedReminder[] = [];
  const due: Contact[] = [];
  for (const contact of pending) {
    const fireAt = atHour(followUpDueDate(contact), hour);
    if (fireAt.getTime() <= now.getTime()) {
      due.push(contact);
      continue;
    }
    const hasDraft = Boolean(followUps[contact.id]?.drafts.email || followUps[contact.id]?.drafts.linkedin);
    upcoming.push({
      id: `${ID_PREFIX}${contact.id}`,
      contactId: contact.id,
      title: `Follow up with ${firstName(contact)} today`,
      body: `${contact.name}${contact.company ? ` at ${contact.company}` : ''}. ${hasDraft ? 'Your draft is ready to send.' : 'Tap to write your follow-up.'}`,
      date: fireAt
    });
  }

  upcoming.sort((a, b) => a.date.getTime() - b.date.getTime());
  const plan = upcoming.slice(0, due.length ? MAX_SCHEDULED - 1 : MAX_SCHEDULED);

  if (due.length) {
    // Highest-value first, so the nudge names the people who matter most.
    const names = [...due].sort((a, b) => b.valueScore - a.valueScore).map(firstName);
    const today = atHour(now, hour);
    plan.unshift({
      id: DIGEST_ID,
      contactId: null,
      title: due.length === 1 ? 'A follow-up is waiting' : `${due.length} follow-ups are waiting`,
      body: `${listNames(names)} ${due.length === 1 ? 'is' : 'are'} due. A quick note now keeps the conversation warm.`,
      date: today.getTime() > now.getTime() ? today : atHour(new Date(now.getTime() + 86_400_000), hour)
    });
  }
  return plan;
}

function signature(reminder: PlannedReminder) {
  return `${reminder.date.getTime()}|${reminder.title}|${reminder.body}`;
}

/**
 * Make the phone's scheduled notifications match the plan, changing only what
 * differs. Returns how many were scheduled and cancelled.
 */
export async function syncReminders(plan: PlannedReminder[]) {
  const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).filter((request) =>
    request.identifier.startsWith(ID_PREFIX)
  );
  const wanted = new Map(plan.map((reminder) => [reminder.id, reminder]));
  let cancelled = 0;
  let added = 0;

  const current = new Map<string, string>();
  for (const request of scheduled) {
    const reminder = wanted.get(request.identifier);
    const existing = (request.content.data as ReminderData | null)?.signature;
    if (!reminder || existing !== signature(reminder)) {
      await Notifications.cancelScheduledNotificationAsync(request.identifier);
      cancelled += 1;
    } else {
      current.set(request.identifier, existing);
    }
  }

  for (const reminder of plan) {
    if (current.get(reminder.id) === signature(reminder)) continue;
    const data: ReminderData = reminder.contactId
      ? { contactId: reminder.contactId, signature: signature(reminder) }
      : { screen: 'FollowUp', signature: signature(reminder) };
    await Notifications.scheduleNotificationAsync({
      identifier: reminder.id,
      content: { title: reminder.title, body: reminder.body, data, sound: 'default' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.date }
    });
    added += 1;
  }
  return { added, cancelled };
}

export async function cancelAllReminders() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((request) => request.identifier.startsWith(ID_PREFIX))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier))
  );
}

// ---------------------------------------------------------------------------
// Settings (per device)
// ---------------------------------------------------------------------------

interface ReminderState {
  hydrated: boolean;
  enabled: boolean;
  /** Set when the user turned reminders on but iOS notifications are blocked. */
  blocked: boolean;
  hydrate: () => Promise<void>;
  /** Turn reminders on (asking iOS for permission) or off. Returns whether they're on. */
  setEnabled: (enabled: boolean) => Promise<boolean>;
}

export const useReminderStore = create<ReminderState>()((set) => ({
  hydrated: false,
  enabled: false,
  blocked: false,

  hydrate: async () => {
    const saved = await AsyncStorage.getItem(SETTINGS_KEY).catch(() => null);
    const enabled = saved ? Boolean((JSON.parse(saved) as { enabled?: boolean }).enabled) : false;
    set({ hydrated: true, enabled });
  },

  setEnabled: async (enabled) => {
    if (enabled) {
      const current = await Notifications.getPermissionsAsync();
      const permission = current.granted || !current.canAskAgain ? current : await Notifications.requestPermissionsAsync();
      if (!permission.granted) {
        set({ blocked: true });
        return false;
      }
    } else {
      await cancelAllReminders().catch(() => undefined);
    }
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ enabled }));
    set({ enabled, blocked: false });
    breadcrumb('reminders', enabled ? 'turned on' : 'turned off');
    return enabled;
  }
}));

/** Show reminders as banners even while Ghosty is open. */
export function configureNotificationDisplay() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false
    })
  });
}

/** Re-plan and sync, reporting (not throwing) failures. */
export async function refreshReminders(contacts: Contact[], followUps: Record<string, FollowUp>) {
  try {
    if (!useReminderStore.getState().enabled) return;
    const plan = planReminders(contacts, followUps, new Date());
    const { added, cancelled } = await syncReminders(plan);
    if (added || cancelled) {
      breadcrumb('reminders', `synced: ${plan.length} planned, ${added} scheduled, ${cancelled} cancelled`);
      if (__DEV__) console.log(`[reminders] ${plan.length} planned · ${added} scheduled · ${cancelled} cancelled`);
    }
  } catch (error) {
    reportError(error, { area: 'reminders' });
  }
}

/** Fire a sample reminder in a few seconds (Profile → Developer). */
export async function sendTestReminder(contact: Contact | undefined) {
  await Notifications.scheduleNotificationAsync({
    identifier: `${ID_PREFIX}test`,
    content: {
      title: contact ? `Follow up with ${firstName(contact)} today` : 'Ghosty reminder test',
      body: contact ? `${contact.name}. Tap to open your draft.` : 'Reminders are working.',
      data: contact ? { contactId: contact.id } : { screen: 'FollowUp' },
      sound: 'default'
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 }
  });
}
