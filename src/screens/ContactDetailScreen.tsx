import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft, Mail, MessageSquareText, PenLine, Trash2 } from 'lucide-react-native';

import { EditContactModal } from '../components/ContactCard/EditContactModal';
import { ValueScore } from '../components/ContactCard/ValueScore';
import { SecondaryButton } from '../components/ui';
import { useAppNavigation, useAppRoute } from '../navigation/types';
import { describeAging } from '../services/aging';
import { companyTierLabels } from '../services/scoring';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';

function priorityLabel(score: number) {
  if (score >= 7) return 'High priority connection';
  if (score >= 4.5) return 'Medium priority connection';
  return 'Lower priority connection';
}

function formatMoney(value: number) {
  return `$${Math.round(value / 1000)}K`;
}

export function ContactDetailScreen() {
  const navigation = useAppNavigation();
  const { params } = useAppRoute<'ContactDetail'>();
  const contact = useGhostyStore((state) => state.contacts.find((item) => item.id === params.contactId));
  const allCaptures = useGhostyStore((state) => state.captures);
  const followUp = useGhostyStore((state) => state.followUps[params.contactId]);
  const event = useGhostyStore((state) => state.events.find((item) => item.id === contact?.eventId));
  const [editing, setEditing] = useState(false);
  const deleteContact = useGhostyStore((state) => state.deleteContact);

  if (!contact) {
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={styles.subtitle}>This contact no longer exists.</Text>
        <SecondaryButton label="Back" onPress={() => navigation.goBack()} />
      </View>
    );
  }
  const captures = allCaptures.filter((capture) => capture.contactId === contact.id);
  const onBack = () => navigation.goBack();
  const onDraft = () => navigation.navigate('Draft', { contactId: contact.id });
  const confirmDelete = () => {
    Alert.alert(
      `Delete ${contact.name}?`,
      'This removes the contact, its conversation notes and its follow-up drafts. It can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            // Leave every screen that shows this contact before it disappears.
            navigation.navigate('Main', { screen: 'FollowUp' });
            deleteContact(contact.id).catch((error: unknown) =>
              Alert.alert('Could not delete', error instanceof Error ? error.message : 'Try again.')
            );
          }
        }
      ]
    );
  };

  return (
    <>
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={styles.iconButton} accessibilityLabel="Back">
          <ArrowLeft size={21} color={colors.text} />
        </Pressable>
        <View style={styles.flex}>
          <Text style={styles.title}>{contact.name}</Text>
          <Text style={styles.subtitle}>
            {[contact.role, contact.company].filter(Boolean).join(' · ')}
            {event ? ` · met at ${event.title}` : ''}
          </Text>
        </View>
        <Pressable onPress={() => setEditing(true)} style={styles.iconButton} accessibilityLabel="Edit contact details">
          <PenLine size={19} color={colors.amber} />
        </Pressable>
      </View>

      {params.attached && (
        <View style={styles.unsureBanner} testID="added-to-contact">
          <Text style={styles.unsureText}>
            {contact.name} was already in your contacts, so Ghosty added this conversation here instead of making a
            duplicate. To follow up on it, open the draft and tap Rewrite all.
          </Text>
        </View>
      )}

      {contact.uncertainFields.length > 0 && (
        <Pressable style={styles.unsureBanner} onPress={() => setEditing(true)}>
          <Text style={styles.unsureText}>
            Ghosty wasn’t sure about the {contact.uncertainFields.join(', ')}. Tap to check.
          </Text>
        </Pressable>
      )}

      <View style={styles.gaugeWrap}>
        <View style={styles.gauge}>
          <Text style={styles.gaugeScore}>{contact.valueScore.toFixed(1)}</Text>
          <Text style={styles.gaugeLabel}>out of 10</Text>
        </View>
        <Text style={styles.priorityLabel}>{priorityLabel(contact.valueScore)}</Text>
        <Text style={styles.infoNote}>
          {followUp?.status === 'sent' && followUp.sentAt
            ? `Followed up ${new Date(followUp.sentAt).toLocaleDateString()}`
            : contact.dueLabel}
        </Text>
      </View>

      {(contact.email || contact.linkedin) && (
        <View style={styles.contextCard}>
          <Text style={styles.contextLabel}>Contact</Text>
          {contact.email ? (
            <Pressable style={styles.linkRow} onPress={() => Linking.openURL(`mailto:${contact.email}`).catch(() => undefined)}>
              <Mail size={16} color={colors.teal} />
              <Text style={styles.linkText}>{contact.email}</Text>
            </Pressable>
          ) : null}
          {contact.linkedin ? <Text style={styles.linkText}>{contact.linkedin}</Text> : null}
        </View>
      )}

      <View style={styles.contextCard}>
        <Text style={styles.contextLabel}>Captured context</Text>
        <Text style={styles.contextText}>{contact.contextSnippet || 'No summary recorded.'}</Text>
        <View style={styles.details}>
          {contact.keyDetails.map((detail) => (
            <Text key={detail} style={styles.detailChip}>
              {detail}
            </Text>
          ))}
        </View>
      </View>

      <View style={styles.breakdownCard}>
        <ValueScore
          score={contact.valueScore}
          baseScore={contact.baseScore}
          agingWeeks={contact.agingWeeks}
          breakdown={contact.valueBreakdown}
        />
        {contact.salaryBand ? (
          <Text style={styles.infoNote}>
            Salary band for “{contact.salaryBand.role}”: {formatMoney(contact.salaryBand.low)}–
            {formatMoney(contact.salaryBand.high)} · {contact.salaryBand.source}. Not a guarantee of compensation.
          </Text>
        ) : null}
        <Text style={styles.infoNote}>
          Company tier: {companyTierLabels[contact.companyTier]}. {describeAging({ weeks: contact.agingWeeks, multiplier: Math.pow(0.9, contact.agingWeeks), lastActionAt: contact.lastActionAt })}
        </Text>
      </View>

      {captures.length > 0 && (
        <View style={styles.contextCard}>
          <Text style={styles.contextLabel}>Conversations ({captures.length})</Text>
          {captures.map((capture) => (
            <View key={capture.id} style={styles.captureRow}>
              <Text style={styles.captureMeta}>
                {new Date(capture.capturedAt).toLocaleString()} · {capture.source === 'voice' ? 'Voice note' : capture.source === 'qr' ? 'QR' : capture.source === 'card' ? 'Business card' : 'Typed note'}
                {capture.company ? ` · ${capture.company}` : ''}
              </Text>
              <Text style={styles.contextText}>{capture.summary || capture.transcript}</Text>
              {capture.actionItems.length > 0 && (
                <Text style={styles.captureMeta}>{capture.actionItems.map((item) => `• ${item}`).join('\n')}</Text>
              )}
            </View>
          ))}
        </View>
      )}

      <Pressable style={styles.primaryButton} onPress={onDraft}>
        <MessageSquareText size={18} color={colors.black} />
        <Text style={styles.primaryText}>{followUp?.status === 'sent' ? 'View Follow-up' : 'Draft Follow-up Message'}</Text>
      </Pressable>

      <Pressable style={styles.deleteRow} onPress={confirmDelete} accessibilityRole="button" testID="delete-contact">
        <Trash2 size={16} color={colors.red} />
        <Text style={styles.deleteText}>Delete contact</Text>
      </Pressable>
    </ScrollView>
    {editing && <EditContactModal contact={contact} onClose={() => setEditing(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12
  },
  deleteText: {
    color: colors.red,
    fontWeight: '800'
  },
  unsureBanner: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 12
  },
  unsureText: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700'
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  linkText: {
    color: colors.teal,
    fontSize: 14,
    fontWeight: '800'
  },
  captureRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    gap: 6
  },
  captureMeta: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 54,
    paddingBottom: 48,
    gap: 22
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900'
  },
  subtitle: {
    color: colors.textMuted,
    marginTop: 3
  },
  gaugeWrap: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12
  },
  gauge: {
    width: 188,
    height: 188,
    borderRadius: 999,
    borderWidth: 16,
    borderColor: colors.amber,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.amber,
    shadowOpacity: 0.28,
    shadowRadius: 28
  },
  gaugeScore: {
    color: colors.amber,
    fontSize: 46,
    fontWeight: '900'
  },
  gaugeLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800'
  },
  priorityLabel: {
    color: colors.amber,
    fontWeight: '900',
    fontSize: 16
  },
  contextCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 12
  },
  contextLabel: {
    color: colors.textMuted,
    fontSize: 11,
    textTransform: 'uppercase',
    fontWeight: '900'
  },
  contextText: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  detailChip: {
    color: colors.text,
    backgroundColor: colors.grayChip,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
    overflow: 'hidden',
    fontSize: 12,
    fontWeight: '700'
  },
  breakdownCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 18
  },
  infoNote: {
    color: colors.teal,
    fontSize: 13,
    fontWeight: '700'
  },
  primaryButton: {
    height: 54,
    borderRadius: 14,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8
  },
  primaryText: {
    color: colors.black,
    fontWeight: '900'
  }
});
