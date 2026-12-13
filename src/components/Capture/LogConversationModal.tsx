// Capture a conversation by voice or text, let the AI turn it into a contact
// card, review and correct it, then save the contact, the capture and drafts.
// Offline, the capture is handed to the offline queue instead (no review
// step), so nothing typed or said at a booth is lost.

import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Mic, Save, Sparkles, Square, X } from 'lucide-react-native';

import { IntentTagPicker } from '../ContactCard/IntentTagPicker';
import { ErrorText, LabeledInput, PrimaryButton } from '../ui';
import { WaveformAnimation } from '../VoiceCapture/WaveformAnimation';
import { deleteCaptureFiles } from '../../offline/files';
import { useIsOnline } from '../../offline/useNetworkStore';
import { isRetryable, transcribeFile } from '../../services/ai';
import { useGhostyStore } from '../../store/useGhostyStore';
import { QueueChunk, useQueueStore } from '../../store/useQueueStore';
import {
  formatElapsed,
  MAX_RECORDING_SECONDS,
  QUIET_BARS,
  RecordingSession,
  setBoothAutoStopHandler,
  useRecorderStore
} from '../../store/useRecorderStore';
import { colors } from '../../theme/colors';
import { CaptureAnalysis, CaptureSource, ConversationCaptureMode, EventCompany, GhostyEvent } from '../../types';

type Busy = null | 'transcribing' | 'analyzing' | 'saving';

const busyLabels: Record<Exclude<Busy, null>, string> = {
  transcribing: 'Transcribing your memo…',
  analyzing: 'Reading the conversation…',
  saving: 'Saving and drafting follow-ups…'
};

export function LogConversationModal({
  event,
  company,
  initialMode = 'voice',
  initialNote = '',
  onClose,
  onSaved,
  onQueued
}: {
  event: GhostyEvent | null;
  company: EventCompany | null;
  initialMode?: 'voice' | 'text';
  initialNote?: string;
  onClose: () => void;
  onSaved: (contactId: string, draftsError: string | null) => void;
  /** Called when the capture was saved to the offline queue instead. */
  onQueued?: (itemId: string) => void;
}) {
  const contacts = useGhostyStore((state) => state.contacts);
  const analyze = useGhostyStore((state) => state.analyze);
  const saveCapture = useGhostyStore((state) => state.saveCapture);

  const [mode, setMode] = useState<ConversationCaptureMode>(initialMode);
  const [note, setNote] = useState(initialNote);
  const [source, setSource] = useState<CaptureSource>('text');
  const [analysis, setAnalysis] = useState<CaptureAnalysis | null>(null);
  const [attachTo, setAttachTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  /** Offer to save to the offline queue after a failure that a retry would fix. */
  const [canQueue, setCanQueue] = useState(false);
  /** Audio from a voice note, kept until this capture is saved or queued. */
  const voiceRef = useRef<{ id: string; chunks: QueueChunk[] } | null>(null);
  const online = useIsOnline();
  const enqueue = useQueueStore((state) => state.enqueue);

  const companyName = company?.name ?? '';

  const runAnalysis = async (text: string, from: CaptureSource) => {
    const transcript = text.trim();
    if (transcript.length < 12) {
      setError('Add a bit more detail: who you met and what you talked about.');
      return;
    }
    setBusy('analyzing');
    setError(null);
    try {
      const result = await analyze(transcript, { company: companyName, eventTitle: event?.title });
      setAnalysis(result);
      setSource(from);
      // Suggest an existing contact with the same name, if there is one.
      const sameName = contacts.find(
        (contact) => result.contact.name && contact.name.toLowerCase() === result.contact.name.toLowerCase()
      );
      setAttachTo(sameName?.id ?? null);
      setMode('review');
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : 'The AI could not read that.');
      setCanQueue(isRetryable(analysisError));
    } finally {
      setBusy(null);
    }
  };

  /** Save this capture to the offline queue; it syncs (without a review step) when online. */
  const saveToQueue = async () => {
    const voice = voiceRef.current;
    const text = note.trim();
    const item = await enqueue({
      id: voice?.id,
      source: voice ? 'voice' : 'text',
      eventId: event?.id ?? null,
      company: companyName,
      chunks: voice?.chunks ?? [],
      // A typed note (or an already-transcribed memo) skips transcription.
      transcript: !voice || voice.chunks.every((chunk) => chunk.transcript !== null) ? text : ''
    });
    voiceRef.current = null;
    onQueued?.(item.id);
    onClose();
  };

  const finishRecording = async (session: RecordingSession | null) => {
    if (!session) return;
    voiceRef.current = { id: session.id, chunks: session.chunks };
    setBusy('transcribing');
    setError(null);
    setCanQueue(false);
    try {
      // Chunks transcribed live while recording are reused.
      const chunks: QueueChunk[] = [];
      for (const chunk of session.chunks) {
        chunks.push({ ...chunk, transcript: chunk.transcript ?? (await transcribeFile(chunk.uri)) });
        voiceRef.current = { id: session.id, chunks: [...chunks, ...session.chunks.slice(chunks.length)] };
      }
      const transcript = chunks
        .map((chunk) => chunk.transcript ?? '')
        .filter(Boolean)
        .join(' ');
      if (!transcript) {
        setBusy(null);
        setError('No speech was detected in the recording. Try again, or type a note.');
        return;
      }
      setNote(transcript);
      await runAnalysis(transcript, 'voice');
    } catch (transcribeError) {
      setBusy(null);
      setError(transcribeError instanceof Error ? transcribeError.message : 'Transcription failed.');
      setCanQueue(isRetryable(transcribeError));
    }
  };

  // The microphone is shared app-wide (see useRecorderStore).
  const status = useRecorderStore((state) => state.status);
  const owner = useRecorderStore((state) => state.owner);
  const elapsed = useRecorderStore((state) => state.elapsed);
  const waveform = useRecorderStore((state) => state.waveform);
  const recorderError = useRecorderStore((state) => state.error);
  const liveTranscript = useRecorderStore((state) => state.liveTranscript);
  const startRecorder = useRecorderStore((state) => state.start);
  const finishRecorder = useRecorderStore((state) => state.finish);
  const resumeRecorder = useRecorderStore((state) => state.resume);
  const cancelRecorder = useRecorderStore((state) => state.cancel);
  const recordingHere = status === 'recording' && owner === 'booth';
  const startingHere = status === 'starting' && owner === 'booth';
  const pausedHere = status === 'paused' && owner === 'booth';
  const busyElsewhere = status !== 'idle' && owner === 'quick';

  // Process the memo if it hits the length limit while this sheet is open.
  const finishRef = useRef(finishRecording);
  finishRef.current = finishRecording;
  useEffect(() => {
    setBoothAutoStopHandler((session) => finishRef.current(session));
    return () => setBoothAutoStopHandler(null);
  }, []);

  const toggleRecording = async () => {
    if (recordingHere || pausedHere) {
      const session = await finishRecorder();
      await finishRecording(session);
    } else if (status === 'idle') {
      await startRecorder('booth', companyName ? `${companyName} booth` : 'Conversation', {
        eventId: event?.id ?? null,
        company: companyName
      });
    }
  };

  const save = async () => {
    if (!analysis) return;
    if (!attachTo && !analysis.contact.name.trim()) {
      setError('Add the person’s name before saving.');
      return;
    }
    const date = analysis.contact.followUpDate;
    if (!attachTo && date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
      setError('Write the follow-up date as YYYY-MM-DD, or leave it blank.');
      return;
    }
    setBusy('saving');
    setError(null);
    try {
      const { contact, draftsError } = await saveCapture({
        source,
        transcript: note.trim(),
        analysis,
        eventId: event?.id ?? null,
        company: companyName,
        attachToContactId: attachTo
      });
      if (voiceRef.current) deleteCaptureFiles(voiceRef.current.id);
      voiceRef.current = null;
      onSaved(contact.id, draftsError);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
      setCanQueue(true);
      setBusy(null);
    }
  };

  const updateContact = (patch: Partial<CaptureAnalysis['contact']>) =>
    setAnalysis((current) => (current ? { ...current, contact: { ...current.contact, ...patch } } : current));

  const close = async () => {
    if (busy === 'saving') return;
    if (owner === 'booth') await cancelRecorder();
    // Audio that was neither saved nor queued is deleted.
    if (voiceRef.current) deleteCaptureFiles(voiceRef.current.id);
    voiceRef.current = null;
    onClose();
  };

  const suggestions = contacts
    .filter((contact) => !companyName || contact.company.toLowerCase() === companyName.toLowerCase())
    .slice(0, 6);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Mic size={20} color={colors.amber} />
              <Text style={styles.title}>{companyName ? `Conversation at ${companyName}` : 'Log a conversation'}</Text>
            </View>
            <Pressable onPress={close} accessibilityLabel="Close">
              <X size={20} color={colors.text} />
            </Pressable>
          </View>

          {mode !== 'review' && (
            <View style={styles.modeTabs}>
              <ModeButton label="Voice note" active={mode === 'voice'} onPress={() => setMode('voice')} disabled={!!busy || recordingHere} />
              <ModeButton label="Type a note" active={mode === 'text'} onPress={() => setMode('text')} disabled={!!busy || recordingHere} />
            </View>
          )}

          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {mode === 'voice' && (
              <>
                <Text style={styles.helper}>
                  Right after the conversation, say who you met, their role and company, what you talked about, and any
                  follow-up date. Up to {MAX_RECORDING_SECONDS / 60} minutes.
                </Text>
                {busyElsewhere && (
                  <Text style={styles.helper}>A quick capture is using the microphone. Finish it first, or type a note.</Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={recordingHere ? 'Stop recording' : 'Start recording'}
                  style={[styles.voiceButton, recordingHere && styles.voiceButtonLive]}
                  onPress={toggleRecording}
                  disabled={!!busy || busyElsewhere || startingHere}
                >
                  {recordingHere ? (
                    <Square size={26} color={colors.red} fill={colors.red} />
                  ) : (
                    <Mic size={26} color={colors.amber} />
                  )}
                  <Text style={styles.voiceButtonText}>
                    {recordingHere || pausedHere
                      ? 'Stop and transcribe'
                      : startingHere
                        ? 'Starting the microphone…'
                        : 'Start voice note'}
                  </Text>
                </Pressable>
                <WaveformAnimation
                  bars={recordingHere ? waveform : QUIET_BARS}
                  active={recordingHere}
                  color={recordingHere ? colors.red : colors.amber}
                />
                <Text style={styles.timer}>{formatElapsed(recordingHere || pausedHere ? elapsed : 0)}</Text>
                {recordingHere && liveTranscript ? <Text style={styles.live}>“{liveTranscript}…”</Text> : null}
                {pausedHere && (
                  <View style={styles.pausedBox}>
                    <Text style={styles.helper}>
                      Paused when Ghosty left the screen. Everything so far is saved.
                    </Text>
                    <PrimaryButton label="Resume recording" onPress={() => resumeRecorder()} />
                  </View>
                )}
                <ErrorText>{recorderError}</ErrorText>
                {note ? (
                  <View style={styles.transcriptBox}>
                    <Text style={styles.fieldLabel}>Transcript</Text>
                    <Text style={styles.transcript}>{note}</Text>
                  </View>
                ) : null}
              </>
            )}

            {mode === 'text' && (
              <>
                <TextInput
                  testID="note-input"
                  value={note}
                  onChangeText={setNote}
                  multiline
                  placeholder="e.g. Met Priya, senior eng manager on Stripe's payments team. They're hiring backend interns; apply by end of January and mention her name."
                  placeholderTextColor={colors.textMuted}
                  style={styles.noteInput}
                  textAlignVertical="top"
                />
                <PrimaryButton
                  label="Analyze conversation"
                  icon={<Sparkles size={18} color={colors.black} />}
                  onPress={() => runAnalysis(note, 'text')}
                  disabled={!!busy}
                />
              </>
            )}

            {mode === 'review' && analysis && (
              <ReviewPanel
                analysis={analysis}
                attachTo={attachTo}
                suggestions={suggestions}
                onAttach={setAttachTo}
                onChange={updateContact}
              />
            )}

            {busy && (
              <View style={styles.busyRow}>
                <ActivityIndicator color={colors.amber} />
                <Text style={styles.helper}>{busyLabels[busy]}</Text>
              </View>
            )}
            <ErrorText>{error}</ErrorText>
            {mode !== 'review' && !online && !busy && !recordingHere && !pausedHere && (
              <Text style={styles.helper}>
                You’re offline. Save this on your phone and Ghosty will finish it when you reconnect.
              </Text>
            )}
            {!busy &&
              !recordingHere &&
              !pausedHere &&
              (canQueue || !online) &&
              (note.trim().length >= 12 || voiceRef.current) && (
                <PrimaryButton label="Save offline · sync later" onPress={saveToQueue} />
              )}
          </ScrollView>

          {mode === 'review' && (
            <View style={styles.footer}>
              <Pressable onPress={() => setMode(source === 'voice' ? 'voice' : 'text')} disabled={!!busy}>
                <Text style={styles.link}>Back</Text>
              </Pressable>
              <PrimaryButton
                label={attachTo ? 'Add to contact' : 'Save contact'}
                icon={<Save size={18} color={colors.black} />}
                onPress={save}
                loading={busy === 'saving'}
                style={styles.saveButton}
              />
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ReviewPanel({
  analysis,
  attachTo,
  suggestions,
  onAttach,
  onChange
}: {
  analysis: CaptureAnalysis;
  attachTo: string | null;
  suggestions: Array<{ id: string; name: string }>;
  onAttach: (contactId: string | null) => void;
  onChange: (patch: Partial<CaptureAnalysis['contact']>) => void;
}) {
  const { contact } = analysis;
  const unsure = contact.uncertainFields;

  return (
    <>
      {analysis.summary ? <Text style={styles.summary}>{analysis.summary}</Text> : null}

      <Text style={styles.fieldLabel}>Who is this?</Text>
      <View style={styles.pills}>
        <Pill label="New contact" active={!attachTo} onPress={() => onAttach(null)} />
        {suggestions.map((item) => (
          <Pill key={item.id} label={item.name} active={attachTo === item.id} onPress={() => onAttach(item.id)} />
        ))}
      </View>

      {!attachTo && (
        <>
          {unsure.length > 0 && (
            <Text style={styles.unsure}>Double-check: {unsure.join(', ')}. The AI wasn’t sure about these.</Text>
          )}
          <LabeledInput label="Name" value={contact.name} onChangeText={(name) => onChange({ name })} />
          <LabeledInput label="Role" value={contact.role ?? ''} onChangeText={(role) => onChange({ role })} />
          <LabeledInput label="Company" value={contact.company ?? ''} onChangeText={(company) => onChange({ company })} />
          <LabeledInput
            label="Email (optional)"
            value={contact.email ?? ''}
            onChangeText={(email) => onChange({ email })}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <LabeledInput
            label="Follow up by (YYYY-MM-DD)"
            value={contact.followUpDate ?? ''}
            onChangeText={(value) => onChange({ followUpDate: value.trim() || null })}
            placeholder="Leave blank for 2 days from now"
          />
          <Text style={styles.fieldLabel}>Relationship</Text>
          <IntentTagPicker value={contact.intentTag} onChange={(intentTag) => onChange({ intentTag })} />
        </>
      )}

      <View style={styles.columns}>
        <View style={styles.column}>
          <Text style={styles.fieldLabel}>Key points</Text>
          <Text style={styles.small}>{analysis.keyPoints.map((point) => `• ${point}`).join('\n') || 'None'}</Text>
        </View>
        <View style={styles.column}>
          <Text style={styles.fieldLabel}>Next steps</Text>
          <Text style={styles.small}>{analysis.actionItems.map((item) => `• ${item}`).join('\n') || 'None'}</Text>
        </View>
      </View>
    </>
  );
}

function ModeButton({
  label,
  active,
  onPress,
  disabled
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable style={[styles.modeButton, active && styles.modeButtonActive]} onPress={onPress} disabled={disabled}>
      <Text style={[styles.modeText, active && styles.modeTextActive]}>{label}</Text>
    </Pressable>
  );
}

function Pill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable style={[styles.pill, active && styles.pillActive]} onPress={onPress}>
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  live: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
    textAlign: 'center'
  },
  pausedBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 12,
    gap: 10
  },
  // Lets the scroll area shrink inside a max-height sheet so it scrolls.
  sheetScroll: {
    flexShrink: 1
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(5,7,10,0.78)',
    justifyContent: 'flex-end'
  },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    paddingBottom: 30,
    gap: 14
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1
  },
  title: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '900',
    flexShrink: 1
  },
  modeTabs: {
    flexDirection: 'row',
    gap: 8
  },
  modeButton: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  modeButtonActive: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.borderStrong
  },
  modeText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '900'
  },
  modeTextActive: {
    color: colors.amber
  },
  body: {
    gap: 14,
    paddingBottom: 8
  },
  helper: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20
  },
  voiceButton: {
    minHeight: 78,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.backgroundSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  voiceButtonLive: {
    borderColor: colors.red,
    backgroundColor: colors.redSoft
  },
  voiceButtonText: {
    color: colors.text,
    fontWeight: '900'
  },
  timer: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center'
  },
  transcriptBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    padding: 12,
    gap: 6
  },
  transcript: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 21
  },
  noteInput: {
    minHeight: 200,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    color: colors.text,
    padding: 14,
    fontSize: 15,
    lineHeight: 22
  },
  fieldLabel: {
    color: colors.textMuted,
    fontSize: 11,
    textTransform: 'uppercase',
    fontWeight: '900'
  },
  summary: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22
  },
  unsure: {
    color: colors.amber,
    fontSize: 13,
    fontWeight: '700'
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  pill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    paddingHorizontal: 11,
    paddingVertical: 8
  },
  pillActive: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft
  },
  pillText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '900'
  },
  pillTextActive: {
    color: colors.amber
  },
  columns: {
    flexDirection: 'row',
    gap: 12
  },
  column: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    padding: 12,
    gap: 8
  },
  small: {
    color: colors.text,
    fontSize: 12,
    lineHeight: 18
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16
  },
  link: {
    color: colors.amber,
    fontWeight: '900'
  },
  saveButton: {
    flex: 1
  }
});
