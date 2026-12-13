import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';

import { useGhostyStore } from '../store/useGhostyStore';
import { refreshReminders, ReminderData, useReminderStore } from './reminders';

/**
 * Keeps the reminder schedule in step with the user's follow-ups, and opens
 * the right screen when a reminder is tapped (also when the tap launched the
 * app). `ready` is true once the signed-in app is showing.
 */
export function useReminders(ready: boolean, open: (data: ReminderData) => void) {
  const contacts = useGhostyStore((state) => state.contacts);
  const followUps = useGhostyStore((state) => state.followUps);
  const enabled = useReminderStore((state) => state.enabled);
  const hydrated = useReminderStore((state) => state.hydrated);

  useEffect(() => {
    useReminderStore.getState().hydrate();
  }, []);

  // Re-plan shortly after the data settles (a sync can change many rows at once).
  useEffect(() => {
    if (!ready || !hydrated || !enabled) return;
    const timer = setTimeout(() => refreshReminders(contacts, followUps), 800);
    return () => clearTimeout(timer);
  }, [ready, hydrated, enabled, contacts, followUps]);

  const readyRef = useRef(ready);
  readyRef.current = ready;
  const openRef = useRef(open);
  openRef.current = open;
  const pending = useRef<ReminderData | null>(null);

  useEffect(() => {
    const handle = (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification.request.content.data as ReminderData | undefined;
      if (!data || (!data.contactId && !data.screen)) return;
      if (readyRef.current) openRef.current(data);
      else pending.current = data;
    };
    // A tap that launched the app arrives before this listener exists.
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        handle(response);
        if (response) Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      })
      .catch(() => undefined);
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (ready && pending.current) {
      openRef.current(pending.current);
      pending.current = null;
    }
  }, [ready]);
}
