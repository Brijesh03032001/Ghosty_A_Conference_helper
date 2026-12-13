// Home screen and the two-tap capture path:
//   tap 1 starts recording, tap 2 stops it. The memo is saved on the phone
//   first (offline queue), then Ghosty transcribes it, builds and saves the
//   contact card, writes the drafts and opens the draft. Offline, it waits
//   safely on the phone and syncs when the connection returns.
// Anything the AI wasn't sure about is flagged on the draft screen.

import { useEffect, useMemo, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { CalendarDays, ChevronDown, CloudOff, PenLine, QrCode, ScanLine, X } from 'lucide-react-native';

import { LogConversationModal } from '../components/Capture/LogConversationModal';
import { SyncQueueList } from '../components/Capture/SyncQueueList';
import { ErrorText, PrimaryButton, SecondaryButton } from '../components/ui';
import { MicButton } from '../components/VoiceCapture/MicButton';
import { ProcessingCard, ProcessingStage } from '../components/VoiceCapture/ProcessingCard';
import { WaveformAnimation } from '../components/VoiceCapture/WaveformAnimation';
import { useAppNavigation } from '../navigation/types';
import { useIsOnline } from '../offline/useNetworkStore';
import { useGhostyStore } from '../store/useGhostyStore';
import { QueueItem, useQueueStore } from '../store/useQueueStore';
import { formatElapsed, QUIET_BARS, useRecorderStore } from '../store/useRecorderStore';
import { colors } from '../theme/colors';
import { GhostyEvent } from '../types';

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Text to start an "Edit as text" note from a queued capture. */
function queuedText(item: QueueItem) {
  return (
    item.transcript ||
    item.chunks
      .map((chunk) => chunk.transcript ?? '')
      .filter(Boolean)
      .join(' ')
  );
}

export function CaptureScreen() {
  const navigation = useAppNavigation();
  const focused = useIsFocused();
  const online = useIsOnline();
  const profile = useGhostyStore((state) => state.profile);
  const events = useGhostyStore((state) => state.events);
  const contacts = useGhostyStore((state) => state.contacts);
  const followUps = useGhostyStore((state) => state.followUps);

  const status = useRecorderStore((state) => state.status);
  const owner = useRecorderStore((state) => state.owner);
  const elapsed = useRecorderStore((state) => state.elapsed);
  const waveform = useRecorderStore((state) => state.waveform);
  const recorderError = useRecorderStore((state) => state.error);
  const errorNeedsSettings = useRecorderStore((state) => state.errorNeedsSettings);
  const liveTranscript = useRecorderStore((state) => state.liveTranscript);
  const pausedReason = useRecorderStore((state) => state.pausedReason);
  const quickEventId = useRecorderStore((state) => state.quickEventId);
  const trackedItemId = useRecorderStore((state) => state.trackedItemId);
  const start = useRecorderStore((state) => state.start);
  const resume = useRecorderStore((state) => state.resume);
  const stopQuickCapture = useRecorderStore((state) => state.stopQuickCapture);
  const cancel = useRecorderStore((state) => state.cancel);
  const setQuickEvent = useRecorderStore((state) => state.setQuickEvent);
  const trackItem = useRecorderStore((state) => state.trackItem);

  const tracked = useQueueStore((state) => state.items.find((item) => item.id === trackedItemId));
  const retry = useQueueStore((state) => state.retry);
  const discard = useQueueStore((state) => state.discard);
  const forget = useQueueStore((state) => state.forget);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [typing, setTyping] = useState<{ note: string } | null>(null);

  const event = events.find((item) => item.id === quickEventId) ?? null;
  const mine = owner === 'quick';
  const recording = mine && status === 'recording';
  const starting = mine && status === 'starting';
  const paused = mine && status === 'paused';
  const stopping = mine && status === 'stopping';
  const processingStage: ProcessingStage | null =
    tracked && (tracked.stage === 'transcribing' || tracked.stage === 'analyzing' || tracked.stage === 'saving')
      ? tracked.stage
      : stopping
        ? 'transcribing'
        : null;
  const waitingOffline = tracked?.stage === 'waiting';
  const needsUser = tracked && (tracked.stage === 'needs_review' || tracked.stage === 'failed');

  // Default to today's event, if there is one.
  useEffect(() => {
    if (quickEventId === null && status === 'idle') {
      const today = events.find((item) => item.startsOn === todayKey());
      if (today) setQuickEvent(today.id);
    }
    // Only when the event list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // Tap 2 lands here when the queue finishes: open the drafted follow-up, or
  // the contact's page if this was someone already in the list.
  useEffect(() => {
    if (focused && tracked?.stage === 'done' && tracked.resultContactId) {
      const contactId = tracked.resultContactId;
      const attached = tracked.attached;
      forget(tracked.id);
      trackItem(null);
      if (attached) navigation.navigate('ContactDetail', { contactId, attached: true });
      else navigation.navigate('Draft', { contactId });
    }
  }, [focused, tracked, forget, trackItem, navigation]);

  const onMicPress = () => {
    if (recording) {
      stopQuickCapture();
    } else if (status === 'idle') {
      start('quick', event ? event.title : 'Quick capture', { eventId: event?.id ?? null, company: '' });
    }
  };

  const editAsText = (item: QueueItem) => {
    setTyping({ note: queuedText(item) });
    discard(item.id);
    if (item.id === trackedItemId) trackItem(null);
  };

  const stats = useMemo(() => {
    const waiting = contacts.filter((contact) => !contact.followedUpAt);
    return {
      contacts: contacts.length,
      dueNow: waiting.filter((contact) => contact.urgency === 'overdue' || contact.urgency === 'today').length,
      sent: Object.values(followUps).filter((followUp) => followUp.status === 'sent').length
    };
  }, [contacts, followUps]);

  const recent = contacts.slice(0, 3);
  const firstName = profile?.name.split(' ')[0] ?? '';

  return (
    <View style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.flex}>
            <Text style={styles.wordmark}>Ghosty</Text>
            <Text style={styles.greeting}>{firstName ? `Hi ${firstName}` : 'Hi'}, who did you just meet?</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan a QR code or business card"
            testID="open-scan"
            style={styles.iconButton}
            onPress={() => navigation.navigate('ScanQR')}
          >
            <ScanLine size={20} color={colors.amber} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show my QR code"
            style={styles.iconButton}
            onPress={() => navigation.navigate('QR')}
          >
            <QrCode size={20} color={colors.amber} />
          </Pressable>
        </View>

        <View style={styles.chipRow}>
          <Pressable
            style={styles.eventChip}
            onPress={() => setPickerOpen(true)}
            disabled={status !== 'idle'}
            accessibilityRole="button"
            accessibilityLabel="Choose the event for this capture"
          >
            <CalendarDays size={16} color={colors.teal} />
            <Text style={styles.eventChipText} numberOfLines={1}>
              {event ? `At ${event.title}` : 'Not at an event'}
            </Text>
            <ChevronDown size={16} color={colors.textMuted} />
          </Pressable>
          {!online && (
            <View style={styles.offlineChip} testID="offline-badge">
              <CloudOff size={14} color={colors.amber} />
              <Text style={styles.offlineText}>Offline · captures are saved</Text>
            </View>
          )}
        </View>

        <View style={styles.captureZone}>
          {processingStage ? (
            <ProcessingCard stage={processingStage} voice={!tracked || tracked.chunks.length > 0} />
          ) : paused ? (
            <View style={styles.pausedCard} testID="paused-card">
              <Text style={styles.pausedTitle}>Recording paused</Text>
              <Text style={styles.helper}>
                {pausedReason === 'background'
                  ? 'Ghosty left the screen, so it saved what you’d said and paused. Nothing was lost.'
                  : 'What you’ve recorded so far is saved.'}{' '}
                {formatElapsed(elapsed)} recorded.
              </Text>
              <PrimaryButton label="Resume recording" onPress={() => resume()} />
              <SecondaryButton label="Finish and draft" onPress={() => stopQuickCapture()} />
              <Pressable onPress={cancel} style={styles.cancel} accessibilityRole="button">
                <X size={15} color={colors.textMuted} />
                <Text style={styles.cancelText}>Discard recording</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {recording && (
                <View style={styles.recordingLabel}>
                  <View style={styles.redDot} />
                  <Text style={styles.recordingText}>Recording · tap again when you’re done</Text>
                </View>
              )}
              <MicButton status={recording ? 'recording' : starting ? 'processing' : 'idle'} onPress={onMicPress} />
              <WaveformAnimation bars={recording ? waveform : QUIET_BARS} active={recording} color={colors.red} />
              <Text style={styles.timer}>{recording ? formatElapsed(elapsed) : ' '}</Text>
              {recording && liveTranscript ? (
                <Text style={styles.live} numberOfLines={4} testID="live-transcript">
                  “{liveTranscript}…”
                </Text>
              ) : null}
              {starting && <Text style={styles.helper}>Starting the microphone…</Text>}
              {!recording && !starting && (
                <Text style={styles.helper}>
                  Tap and spend ~15 seconds on who you met, their role and company, what you talked about and when to
                  follow up. Tap again and Ghosty drafts the follow-up.
                </Text>
              )}
              {recording && (
                <Pressable onPress={cancel} style={styles.cancel} accessibilityRole="button">
                  <X size={15} color={colors.textMuted} />
                  <Text style={styles.cancelText}>Discard recording</Text>
                </Pressable>
              )}
            </>
          )}
        </View>

        <ErrorText>{recorderError}</ErrorText>
        {recorderError && errorNeedsSettings ? (
          <SecondaryButton label="Open Settings" onPress={() => Linking.openSettings().catch(() => undefined)} />
        ) : null}

        {tracked && waitingOffline && (
          <View style={styles.savedCard} testID="saved-offline">
            <CloudOff size={18} color={colors.amber} />
            <View style={styles.flex}>
              <Text style={styles.errorTitle}>Saved on your phone</Text>
              <Text style={styles.helper}>
                {online
                  ? 'Syncing… Ghosty will open the draft when it’s ready.'
                  : tracked.chunks.length > 0
                    ? 'You’re offline. Ghosty will transcribe this and draft the follow-up as soon as you reconnect.'
                    : 'You’re offline. Ghosty will build the contact card and draft the follow-up as soon as you reconnect.'}
              </Text>
            </View>
          </View>
        )}

        {tracked && needsUser && (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>
              {tracked.recovered ? 'Recovered an interrupted memo' : 'That memo didn’t go through'}
            </Text>
            <Text style={styles.helper}>{tracked.error}</Text>
            {queuedText(tracked) ? <Text style={styles.transcript}>“{queuedText(tracked)}”</Text> : null}
            <View style={styles.errorActions}>
              <SecondaryButton label={tracked.recovered ? 'Process it' : 'Try again'} onPress={() => retry(tracked.id)} />
              <SecondaryButton label="Edit as text" onPress={() => editAsText(tracked)} />
              <SecondaryButton
                label="Discard"
                onPress={() => {
                  discard(tracked.id);
                  trackItem(null);
                }}
              />
            </View>
          </View>
        )}

        {status === 'idle' && !processingStage && (
          <Pressable style={styles.typeLink} onPress={() => setTyping({ note: '' })} accessibilityRole="button">
            <PenLine size={16} color={colors.amber} />
            <Text style={styles.typeLinkText}>Type a note instead</Text>
          </Pressable>
        )}

        <SyncQueueList excludeId={trackedItemId} onEditAsText={editAsText} />

        <View style={styles.statRow}>
          <Stat value={stats.contacts} label="contacts" tone={colors.teal} />
          <Stat value={stats.dueNow} label="due now" tone={stats.dueNow ? colors.red : colors.text} />
          <Stat value={stats.sent} label="followed up" tone={colors.text} />
        </View>

        {recent.length > 0 && (
          <View style={styles.recentBlock}>
            <Text style={styles.sectionTitle}>Latest connections</Text>
            {recent.map((contact) => (
              <Pressable
                key={contact.id}
                style={styles.miniCard}
                onPress={() => navigation.navigate('ContactDetail', { contactId: contact.id })}
              >
                <View style={styles.miniAvatar}>
                  <Text style={styles.miniAvatarText}>{contact.initials}</Text>
                </View>
                <View style={styles.miniBody}>
                  <Text style={styles.miniName}>{contact.name}</Text>
                  <Text style={styles.miniMeta} numberOfLines={1}>
                    {[contact.role, contact.company].filter(Boolean).join(' · ')} · {contact.dueLabel}
                  </Text>
                </View>
                <Text style={styles.miniScore}>{contact.valueScore.toFixed(1)}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      <EventPicker
        open={pickerOpen}
        events={events}
        selectedId={quickEventId}
        onSelect={(eventId) => {
          setQuickEvent(eventId);
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
      />

      {typing && (
        <LogConversationModal
          event={event}
          company={null}
          initialMode="text"
          initialNote={typing.note}
          onClose={() => setTyping(null)}
          onSaved={(contactId) => {
            setTyping(null);
            navigation.navigate('Draft', { contactId });
          }}
          onQueued={(itemId) => {
            setTyping(null);
            trackItem(itemId);
          }}
        />
      )}
    </View>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: tone }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function EventPicker({
  open,
  events,
  selectedId,
  onSelect,
  onClose
}: {
  open: boolean;
  events: GhostyEvent[];
  selectedId: string | null;
  onSelect: (eventId: string | null) => void;
  onClose: () => void;
}) {
  const options: Array<{ id: string | null; label: string; meta: string }> = [
    { id: null, label: 'Not at an event', meta: 'Save the contact without an event' },
    ...events.map((event) => ({ id: event.id, label: event.title, meta: event.startsOn ?? 'Date not set' }))
  ];
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <View style={styles.pickerSheet}>
          <Text style={styles.sectionTitle}>Where are you?</Text>
          {options.map((option) => (
            <Pressable
              key={option.id ?? 'none'}
              style={[styles.pickerRow, option.id === selectedId && styles.pickerRowActive]}
              onPress={() => onSelect(option.id)}
            >
              <Text style={styles.miniName}>{option.label}</Text>
              <Text style={styles.miniMeta}>{option.meta}</Text>
            </Pressable>
          ))}
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 0
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8
  },
  offlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 10,
    paddingVertical: 7
  },
  offlineText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: '900'
  },
  live: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingHorizontal: 12
  },
  pausedCard: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 16,
    gap: 10
  },
  pausedTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900'
  },
  savedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 14
  },
  root: {
    flex: 1,
    backgroundColor: colors.background
  },
  screen: {
    flex: 1
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 56,
    paddingBottom: 130,
    gap: 18
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10
  },
  wordmark: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '900'
  },
  greeting: {
    color: colors.textMuted,
    fontSize: 15,
    marginTop: 4
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  eventChip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  eventChipText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1
  },
  captureZone: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 8,
    minHeight: 360,
    justifyContent: 'center'
  },
  recordingLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  redDot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    backgroundColor: colors.red
  },
  recordingText: {
    color: colors.red,
    fontWeight: '900'
  },
  timer: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900'
  },
  helper: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center'
  },
  cancel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6
  },
  cancelText: {
    color: colors.textMuted,
    fontWeight: '800'
  },
  errorCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.red,
    backgroundColor: colors.redSoft,
    padding: 16,
    gap: 10
  },
  errorTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900'
  },
  transcript: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
    fontStyle: 'italic'
  },
  errorActions: {
    gap: 8
  },
  typeLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  typeLinkText: {
    color: colors.amber,
    fontWeight: '900'
  },
  statRow: {
    flexDirection: 'row',
    gap: 10
  },
  stat: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 4
  },
  statValue: {
    fontSize: 22,
    fontWeight: '900'
  },
  statLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '800'
  },
  recentBlock: {
    gap: 10
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900'
  },
  miniCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  miniAvatar: {
    width: 42,
    height: 42,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  miniAvatarText: {
    color: colors.amber,
    fontWeight: '900'
  },
  miniBody: {
    flex: 1,
    minWidth: 0
  },
  miniName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900'
  },
  miniMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 3
  },
  miniScore: {
    color: colors.amber,
    fontSize: 18,
    fontWeight: '900'
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(5,7,10,0.78)',
    justifyContent: 'center',
    padding: 22
  },
  pickerSheet: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 10
  },
  pickerRow: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    padding: 12
  },
  pickerRowActive: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft
  }
});
