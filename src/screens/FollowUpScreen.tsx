import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Bell } from 'lucide-react-native';

import { PriorityQueue } from '../components/FollowUp/PriorityQueue';
import { useAppNavigation } from '../navigation/types';
import { useReminderStore } from '../notifications/reminders';
import { rankFollowUps } from '../services/scoring';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';

export function FollowUpScreen() {
  const navigation = useAppNavigation();
  const contacts = useGhostyStore((state) => state.contacts);
  const queue = useMemo(() => rankFollowUps(contacts), [contacts]);
  const remindersOn = useReminderStore((state) => state.enabled);
  const remindersHydrated = useReminderStore((state) => state.hydrated);
  const blocked = useReminderStore((state) => state.blocked);
  const setReminders = useReminderStore((state) => state.setEnabled);
  const pending = contacts.some((contact) => !contact.followedUpAt);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.pageHeader}>
        <Text style={styles.title}>Follow Up</Text>
        <Text style={styles.subtitle}>Highest-value relationships first · scores age 10% per week without action</Text>
      </View>
      {remindersHydrated && !remindersOn && pending && (
        <View style={styles.nudge} testID="reminder-nudge">
          <Bell size={18} color={colors.amber} />
          <Text style={styles.nudgeText}>
            {blocked
              ? 'Notifications are off for Ghosty. Turn them on in Settings to get follow-up reminders.'
              : 'Get a reminder on the day each follow-up is due.'}
          </Text>
          {!blocked && (
            <Pressable onPress={() => setReminders(true)} accessibilityRole="button" testID="reminder-nudge-on">
              <Text style={styles.nudgeAction}>Turn on</Text>
            </Pressable>
          )}
        </View>
      )}
      <PriorityQueue contacts={queue} onSelect={(contact) => navigation.navigate('Draft', { contactId: contact.id })} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 56,
    paddingBottom: 130,
    gap: 22
  },
  pageHeader: {
    gap: 5
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900'
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 13
  },
  nudge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 14
  },
  nudgeText: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700'
  },
  nudgeAction: {
    color: colors.amber,
    fontWeight: '900'
  }
});
