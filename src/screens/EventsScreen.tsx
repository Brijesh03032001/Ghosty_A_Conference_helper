import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock,
  Link as LinkIcon,
  MapPin,
  Mic,
  Plus,
  Sparkles,
  Trash2,
  Users,
  X
} from 'lucide-react-native';

import { LogConversationModal } from '../components/Capture/LogConversationModal';
import { ErrorText, LabeledInput, PrimaryButton, SecondaryButton } from '../components/ui';
import { useAppNavigation, useAppRoute } from '../navigation/types';
import { NewEventInput, useGhostyStore } from '../store/useGhostyStore';
import { useRecorderStore } from '../store/useRecorderStore';
import { colors } from '../theme/colors';
import { EventCompany, GhostyEvent } from '../types';

type CaptureTarget = { event: GhostyEvent | null; company: EventCompany | null };

/** After a capture was saved to the offline queue, follow it on the Capture screen. */
function useOpenQueuedCapture() {
  const navigation = useAppNavigation();
  const trackItem = useRecorderStore((state) => state.trackItem);
  return (itemId: string) => {
    trackItem(itemId);
    navigation.navigate('Main', { screen: 'Capture' });
  };
}

/** After a capture is saved, open its draft (or the contact if drafts failed). */
function useOpenSavedCapture() {
  const navigation = useAppNavigation();
  return (contactId: string, draftsError: string | null) => {
    if (draftsError) {
      Alert.alert('Contact saved', `Follow-up drafts couldn’t be written yet: ${draftsError} You can generate them from Follow Up.`);
      navigation.navigate('ContactDetail', { contactId });
    } else {
      navigation.navigate('Draft', { contactId });
    }
  };
}

export function EventsScreen() {
  const navigation = useAppNavigation();
  const events = useGhostyStore((state) => state.events);
  const contacts = useGhostyStore((state) => state.contacts);
  const [addOpen, setAddOpen] = useState(false);
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget | null>(null);
  const openSaved = useOpenSavedCapture();
  const openQueued = useOpenQueuedCapture();

  return (
    <View style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.pageTitle}>Events</Text>
          <Pressable style={styles.addEventButton} onPress={() => setAddOpen(true)}>
            <Plus size={18} color={colors.black} />
            <Text style={styles.addEventText}>Add Event</Text>
          </Pressable>
        </View>

        <Pressable style={styles.quickCapture} onPress={() => setCaptureTarget({ event: null, company: null })}>
          <Mic size={20} color={colors.amber} />
          <View style={styles.flex}>
            <Text style={styles.quickTitle}>Log a conversation</Text>
            <Text style={styles.metaText}>Met someone outside an event? Capture it here.</Text>
          </View>
        </Pressable>

        {events.length === 0 ? (
          <View style={styles.emptyCard}>
            <Sparkles size={26} color={colors.amber} />
            <Text style={styles.emptyTitle}>Add your first event</Text>
            <Text style={styles.emptyText}>
              Paste the event page or exhibitor list and Ghosty builds a booth-by-booth plan tailored to your goals.
            </Text>
            <PrimaryButton label="Add Event" onPress={() => setAddOpen(true)} />
          </View>
        ) : (
          events.map((event) => {
            const met = contacts.filter((contact) => contact.eventId === event.id).length;
            return (
              <View key={event.id} style={styles.eventCard}>
                <View style={styles.eventTop}>
                  <View style={styles.flex}>
                    <Text style={styles.eventTitle}>{event.title}</Text>
                    {event.location ? (
                      <View style={styles.metaRow}>
                        <MapPin size={16} color={colors.textMuted} />
                        <Text style={styles.metaText}>{event.location}</Text>
                      </View>
                    ) : null}
                    <View style={styles.metaRow}>
                      <CalendarDays size={16} color={colors.textMuted} />
                      <Text style={styles.metaText}>
                        {[formatDate(event.startsOn), event.timeLabel].filter(Boolean).join(' · ') || 'Date not set'}
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Users size={16} color={colors.textMuted} />
                      <Text style={styles.metaText}>
                        {event.companies.length} companies · {met} {met === 1 ? 'person' : 'people'} met
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.liveBadge}>{eventStatus(event.startsOn)}</Text>
                </View>
                <Pressable style={styles.outlineButton} onPress={() => navigation.navigate('EventDetail', { eventId: event.id })}>
                  <Text style={styles.outlineText}>View Event</Text>
                  <ArrowLeft size={18} color={colors.amber} style={styles.arrowFlip} />
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>

      {addOpen && (
        <AddEventModal
          onClose={() => setAddOpen(false)}
          onCreated={(event) => {
            setAddOpen(false);
            navigation.navigate('EventDetail', { eventId: event.id });
          }}
        />
      )}

      {captureTarget && (
        <LogConversationModal
          event={captureTarget.event}
          company={captureTarget.company}
          onClose={() => setCaptureTarget(null)}
          onSaved={(contactId, draftsError) => {
            setCaptureTarget(null);
            openSaved(contactId, draftsError);
          }}
          onQueued={(itemId) => {
            setCaptureTarget(null);
            openQueued(itemId);
          }}
        />
      )}
    </View>
  );
}

export function EventDetailScreen() {
  const navigation = useAppNavigation();
  const { params } = useAppRoute<'EventDetail'>();
  const event = useGhostyStore((state) => state.events.find((item) => item.id === params.eventId));
  const [captureCompany, setCaptureCompany] = useState<EventCompany | null | undefined>(undefined);
  const openSaved = useOpenSavedCapture();
  const openQueued = useOpenQueuedCapture();

  if (!event) {
    return (
      <View style={[styles.root, styles.content]}>
        <Text style={styles.metaText}>This event no longer exists.</Text>
        <SecondaryButton label="Back" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <EventDetail
        event={event}
        onBack={() => navigation.goBack()}
        onCapture={(company) => setCaptureCompany(company)}
        onOpenContact={(contactId) => navigation.navigate('ContactDetail', { contactId })}
      />
      {captureCompany !== undefined && (
        <LogConversationModal
          event={event}
          company={captureCompany}
          onClose={() => setCaptureCompany(undefined)}
          onSaved={(contactId, draftsError) => {
            setCaptureCompany(undefined);
            openSaved(contactId, draftsError);
          }}
          onQueued={(itemId) => {
            setCaptureCompany(undefined);
            openQueued(itemId);
          }}
        />
      )}
    </View>
  );
}

function EventDetail({
  event,
  onBack,
  onCapture,
  onOpenContact
}: {
  event: GhostyEvent;
  onBack: () => void;
  onCapture: (company: EventCompany | null) => void;
  onOpenContact: (contactId: string) => void;
}) {
  const contacts = useGhostyStore((state) => state.contacts);
  const removeEvent = useGhostyStore((state) => state.removeEvent);
  const [expanded, setExpanded] = useState<string | null>(null);
  const metHere = contacts.filter((contact) => contact.eventId === event.id);

  const confirmDelete = () => {
    Alert.alert('Delete this event?', 'The event and its booth plan are removed. Contacts you met stay in your network.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          removeEvent(event.id)
            .then(onBack)
            .catch((error: unknown) =>
              Alert.alert('Could not delete', error instanceof Error ? error.message : 'Try again.')
            );
        }
      }
    ]);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.detailHeader}>
        <Text style={[styles.pageTitle, styles.flex]}>{event.title}</Text>
        <Pressable style={styles.backButton} onPress={onBack}>
          <ArrowLeft size={18} color={colors.text} />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
      </View>

      <View style={styles.infoCard}>
        {event.location ? (
          <View style={styles.metaRow}>
            <MapPin size={17} color={colors.textMuted} />
            <Text style={styles.metaText}>{event.location}</Text>
            <Text style={styles.liveBadge}>{eventStatus(event.startsOn)}</Text>
          </View>
        ) : null}
        <View style={styles.metaRow}>
          <CalendarDays size={17} color={colors.textMuted} />
          <Text style={styles.metaText}>{formatDate(event.startsOn) || 'Date not set'}</Text>
          {event.timeLabel ? (
            <>
              <Clock size={17} color={colors.textMuted} />
              <Text style={styles.metaText}>{event.timeLabel}</Text>
            </>
          ) : null}
        </View>
        {[event.homepageUrl, event.exhibitorUrl].filter(Boolean).map((url) => (
          <Pressable key={url} style={styles.metaRow} onPress={() => Linking.openURL(withScheme(url)).catch(() => undefined)}>
            <LinkIcon size={17} color={colors.teal} />
            <Text style={[styles.metaText, styles.linkText]} numberOfLines={1}>
              {url}
            </Text>
          </Pressable>
        ))}
      </View>

      <SecondaryButton label="Log a conversation (no booth)" onPress={() => onCapture(null)} />

      {metHere.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <Users size={22} color={colors.text} />
            <Text style={styles.sectionTitle}>People you met</Text>
          </View>
          {metHere.map((contact) => (
            <Pressable key={contact.id} style={styles.personRow} onPress={() => onOpenContact(contact.id)}>
              <View style={styles.personAvatar}>
                <Text style={styles.personInitials}>{contact.initials}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.companyName}>{contact.name}</Text>
                <Text style={styles.metaText}>{[contact.role, contact.company].filter(Boolean).join(' · ')}</Text>
              </View>
              <Text style={styles.score}>{contact.valueScore.toFixed(1)}</Text>
            </Pressable>
          ))}
        </>
      )}

      <View style={styles.sectionHeader}>
        <Building2 size={22} color={colors.text} />
        <Text style={styles.sectionTitle}>Attending Companies</Text>
      </View>

      {event.companies.length === 0 ? (
        <Text style={styles.metaText}>
          No companies were found for this event. You can still log conversations above.
        </Text>
      ) : (
        <View style={styles.companyList}>
          {event.companies.map((company) => {
            const isOpen = expanded === company.name;
            const known = contacts.filter((contact) => contact.company.toLowerCase() === company.name.toLowerCase()).length;
            return (
              <View key={company.name} style={styles.companyCard}>
                <View style={styles.companyTop}>
                  <View style={styles.companyLogo}>
                    <Text style={styles.companyLogoText}>{company.name.slice(0, 1).toUpperCase()}</Text>
                  </View>
                  <View style={styles.companyBody}>
                    <Text style={styles.companyName}>
                      {company.name}
                      {company.booth ? ` · Booth ${company.booth.replace(/^#/, '')}` : ''}
                    </Text>
                    <View style={styles.companyMeta}>
                      <Text style={[styles.priorityChip, company.priority === 'Low' && styles.priorityLow]}>
                        {company.priority} priority
                      </Text>
                      <Text style={styles.attendingText}>{company.hiringSignal}</Text>
                    </View>
                  </View>
                </View>
                <View style={styles.companyActions}>
                  <Pressable style={styles.recordButton} onPress={() => setExpanded(isOpen ? null : company.name)}>
                    <Text style={styles.recordButtonText}>Summary</Text>
                    {isOpen ? <ChevronUp size={18} color={colors.amber} /> : <ChevronDown size={18} color={colors.amber} />}
                  </Pressable>
                  <Pressable style={styles.attendButton} onPress={() => onCapture(company)}>
                    <Mic size={17} color={colors.black} />
                    <Text style={styles.attendText}>Attend Booth</Text>
                  </Pressable>
                </View>

                {isOpen && (
                  <View style={styles.expandedPanel}>
                    {company.about ? (
                      <>
                        <Text style={styles.expandedTitle}>About {company.name}</Text>
                        <Text style={styles.expandedText}>{company.about}</Text>
                      </>
                    ) : null}
                    {company.whyTarget ? (
                      <>
                        <Text style={styles.expandedTitle}>Why it matters for you</Text>
                        <Text style={styles.expandedText}>{company.whyTarget}</Text>
                      </>
                    ) : null}
                    {company.recruiters.length > 0 && (
                      <>
                        <Text style={styles.expandedTitle}>People listed</Text>
                        <Text style={styles.expandedText}>{company.recruiters.join(', ')}</Text>
                      </>
                    )}
                    {company.pitchHint ? (
                      <>
                        <Text style={styles.expandedTitle}>Opening line</Text>
                        <Text style={styles.pitchText}>“{company.pitchHint}”</Text>
                      </>
                    ) : null}
                    {company.talkingPoints.length > 0 && (
                      <>
                        <Text style={styles.expandedTitle}>Talking points</Text>
                        <Text style={styles.expandedText}>{company.talkingPoints.map((point) => `• ${point}`).join('\n')}</Text>
                      </>
                    )}
                    <Text style={styles.expandedText}>People you know here: {known}</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      <Pressable style={styles.deleteRow} onPress={confirmDelete}>
        <Trash2 size={16} color={colors.red} />
        <Text style={styles.deleteText}>Delete event</Text>
      </Pressable>
    </ScrollView>
  );
}

function AddEventModal({ onClose, onCreated }: { onClose: () => void; onCreated: (event: GhostyEvent) => void }) {
  const addEvent = useGhostyStore((state) => state.addEvent);
  const [form, setForm] = useState<NewEventInput>({
    title: '',
    location: '',
    startsOn: null,
    timeLabel: '',
    homepageUrl: '',
    exhibitorUrl: '',
    notes: ''
  });
  const [dateText, setDateText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof NewEventInput) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    if (!form.title.trim()) {
      setError('Give the event a name.');
      return;
    }
    const date = dateText.trim();
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
      setError('Write the date as YYYY-MM-DD, or leave it blank.');
      return;
    }
    if (!form.homepageUrl.trim() && !form.exhibitorUrl.trim() && !form.notes.trim()) {
      setError('Add an event link or paste the exhibitor list so Ghosty has something to read.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { event, warnings } = await addEvent({
        ...form,
        title: form.title.trim(),
        location: form.location.trim(),
        timeLabel: form.timeLabel.trim(),
        homepageUrl: form.homepageUrl.trim(),
        exhibitorUrl: form.exhibitorUrl.trim(),
        notes: form.notes.trim(),
        startsOn: date || null
      });
      if (warnings.length) {
        Alert.alert('Event added', warnings.join('\n\n'));
      }
      onCreated(event);
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : 'Could not add the event.');
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.addSheet}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleRow}>
              <Sparkles size={20} color={colors.amber} />
              <Text style={styles.modalTitle}>Add Event with AI</Text>
            </View>
            <Pressable onPress={onClose} disabled={busy} accessibilityLabel="Close">
              <X size={20} color={colors.text} />
            </Pressable>
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.modalSubtitle}>
              Ghosty reads the event page and exhibitor list, then ranks each company for your goals. Pasting the list
              works best when the site needs a login or JavaScript.
            </Text>
            <LabeledInput label="Event name" value={form.title} onChangeText={set('title')} placeholder="e.g. ASU Career & Internship Fair" />
            <LabeledInput label="Location" value={form.location} onChangeText={set('location')} placeholder="e.g. Tempe, AZ" />
            <LabeledInput
              label="Date (YYYY-MM-DD)"
              value={dateText}
              onChangeText={setDateText}
              placeholder="2027-02-10"
              keyboardType="numbers-and-punctuation"
            />
            <LabeledInput label="Time" value={form.timeLabel} onChangeText={set('timeLabel')} placeholder="e.g. 10 AM – 3 PM" />
            <LabeledInput
              label="Event page link"
              value={form.homepageUrl}
              onChangeText={set('homepageUrl')}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://…"
            />
            <LabeledInput
              label="Exhibitor or sponsor list link"
              value={form.exhibitorUrl}
              onChangeText={set('exhibitorUrl')}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://…"
            />
            <LabeledInput
              label="Or paste the exhibitor list"
              value={form.notes}
              onChangeText={set('notes')}
              multiline
              placeholder="Company names, booth numbers, roles they're hiring for…"
            />
            <ErrorText>{error}</ErrorText>
            <PrimaryButton label={busy ? 'Building your plan…' : 'Build my booth plan'} onPress={submit} loading={busy} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function eventStatus(startsOn: string | null) {
  if (!startsOn) return 'Planned';
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  if (startsOn === todayKey) return 'Today';
  return startsOn > todayKey ? 'Upcoming' : 'Past';
}

function formatDate(startsOn: string | null) {
  if (!startsOn) return '';
  const date = new Date(`${startsOn}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? startsOn
    : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function withScheme(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

const styles = StyleSheet.create({
  // Lets the scroll area shrink inside a max-height sheet so it scrolls.
  sheetScroll: {
    flexShrink: 1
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
    paddingBottom: 124,
    gap: 18
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14
  },
  pageTitle: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '900',
    flexShrink: 1
  },
  addEventButton: {
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.amber,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  addEventText: {
    color: colors.black,
    fontWeight: '900'
  },
  quickCapture: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  quickTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900'
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 20,
    gap: 12,
    alignItems: 'center'
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900'
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center'
  },
  eventCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 16
  },
  eventTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12
  },
  eventTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
    marginBottom: 6
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    marginTop: 7
  },
  metaText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700'
  },
  linkText: {
    color: colors.teal,
    flexShrink: 1
  },
  liveBadge: {
    color: colors.teal,
    backgroundColor: colors.tealSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    overflow: 'hidden',
    fontSize: 12,
    fontWeight: '900',
    alignSelf: 'flex-start'
  },
  outlineButton: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  outlineText: {
    color: colors.amber,
    fontWeight: '900'
  },
  arrowFlip: {
    transform: [{ rotate: '180deg' }]
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingTop: 8
  },
  backText: {
    color: colors.text,
    fontWeight: '800'
  },
  infoCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900'
  },
  personRow: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  personAvatar: {
    width: 42,
    height: 42,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  personInitials: {
    color: colors.amber,
    fontWeight: '900'
  },
  score: {
    color: colors.amber,
    fontSize: 18,
    fontWeight: '900'
  },
  companyList: {
    gap: 14
  },
  companyCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 14
  },
  companyTop: {
    flexDirection: 'row',
    gap: 12
  },
  companyLogo: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: colors.backgroundSoft,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  companyLogoText: {
    color: colors.amber,
    fontSize: 24,
    fontWeight: '900'
  },
  companyBody: {
    flex: 1,
    minWidth: 0,
    gap: 8
  },
  companyName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900'
  },
  companyMeta: {
    gap: 6
  },
  priorityChip: {
    color: colors.amber,
    backgroundColor: colors.amberSoft,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
    overflow: 'hidden',
    fontSize: 11,
    fontWeight: '900',
    alignSelf: 'flex-start'
  },
  priorityLow: {
    color: colors.textMuted,
    backgroundColor: colors.grayChip
  },
  attendingText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800'
  },
  companyActions: {
    flexDirection: 'row',
    gap: 12
  },
  attendButton: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    backgroundColor: colors.amber,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  attendText: {
    color: colors.black,
    fontWeight: '900'
  },
  recordButton: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  recordButtonText: {
    color: colors.amber,
    fontWeight: '900'
  },
  expandedPanel: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 14,
    gap: 8
  },
  expandedTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    marginTop: 4
  },
  expandedText: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20
  },
  pitchText: {
    color: colors.text,
    backgroundColor: colors.backgroundSoft,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    overflow: 'hidden',
    fontSize: 13,
    lineHeight: 20,
    fontStyle: 'italic'
  },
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5,7,10,0.78)',
    justifyContent: 'flex-end'
  },
  addSheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 20,
    gap: 16
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1
  },
  modalTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '900',
    flexShrink: 1
  },
  modalSubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20
  },
  modalBody: {
    gap: 14,
    paddingBottom: 24
  }
});
