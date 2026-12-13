// Add someone you met: scan their contact QR (MECARD/vCard, e.g. their Ghosty
// QR), photograph their business card (read by a vision model on the server),
// or enter the details by hand. Every way ends in the same review form, and
// the contact goes through the offline queue, so it is saved on the phone
// first and synced when there's a connection.

import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { ArrowLeft, Camera, IdCard, ImageIcon, Keyboard } from 'lucide-react-native';

import { ErrorText, LabeledInput, PrimaryButton, SecondaryButton } from '../components/ui';
import { useAppNavigation } from '../navigation/types';
import { AIError, scanCard } from '../services/ai';
import { describeQrContact, parseContactQr, ScannedContact } from '../services/qr';
import { useQueueStore } from '../store/useQueueStore';
import { useRecorderStore } from '../store/useRecorderStore';
import { colors } from '../theme/colors';

const EMPTY: ScannedContact = { name: '', email: '', phone: '', url: '', title: '', company: '', note: '' };

export function ScanQRScreen() {
  const navigation = useAppNavigation();
  const [permission, requestPermission] = useCameraPermissions();
  const enqueue = useQueueStore((state) => state.enqueue);
  const quickEventId = useRecorderStore((state) => state.quickEventId);
  const trackItem = useRecorderStore((state) => state.trackItem);

  const [form, setForm] = useState<ScannedContact | null>(null);
  /** Where the form's details came from. */
  const [via, setVia] = useState<'qr' | 'card'>('qr');
  const [uncertain, setUncertain] = useState<string[]>([]);
  const [readingCard, setReadingCard] = useState(false);
  const [conversation, setConversation] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const handled = useRef(false);

  const onScanned = ({ data }: { data: string }) => {
    if (handled.current) return;
    const contact = parseContactQr(data);
    if (!contact) {
      setScanError('That QR code isn’t a contact card. Try another, or enter the details by hand.');
      return;
    }
    handled.current = true;
    setScanError(null);
    setVia('qr');
    setUncertain([]);
    setForm(contact);
  };

  const readBusinessCard = async (from: 'camera' | 'library') => {
    setScanError(null);
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
    let picked: ImagePicker.ImagePickerResult;
    try {
      if (from === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setScanError('Ghosty needs the camera to photograph the card. You can allow it in Settings.');
          return;
        }
        picked = await ImagePicker.launchCameraAsync(options);
      } else {
        picked = await ImagePicker.launchImageLibraryAsync(options);
      }
    } catch {
      setScanError(from === 'camera' ? 'The camera isn’t available here. Choose a photo instead.' : 'Couldn’t open your photos.');
      return;
    }
    const photo = picked.canceled ? null : picked.assets[0];
    if (!photo) return;

    setReadingCard(true);
    try {
      const reading = await scanCard({ uri: photo.uri, width: photo.width });
      handled.current = true;
      setVia('card');
      setUncertain(reading.uncertainFields);
      setForm({ ...EMPTY, ...reading.contact });
    } catch (error) {
      setScanError(
        error instanceof AIError && error.code === 'offline'
          ? 'Reading a card needs a connection. Enter the details instead, and Ghosty will sync them later.'
          : error instanceof Error
            ? error.message
            : 'Couldn’t read that card.'
      );
    } finally {
      setReadingCard(false);
    }
  };

  const set = (key: keyof ScannedContact) => (value: string) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));

  const save = async () => {
    if (!form?.name.trim()) {
      setError('Add their name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const contact = { ...form, name: form.name.trim() };
      const item = await enqueue({
        source: via,
        eventId: quickEventId,
        transcript: describeQrContact(contact, [contact.note, conversation].filter(Boolean).join(' '), via),
        prefill: {
          name: contact.name,
          email: contact.email.trim() || undefined,
          linkedin: /linkedin\.com/i.test(contact.url) ? contact.url.trim() : undefined,
          role: contact.title.trim() || undefined,
          company: contact.company.trim() || undefined
        }
      });
      trackItem(item.id);
      navigation.navigate('Main', { screen: 'Capture' });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable style={styles.back} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <ArrowLeft size={20} color={colors.text} />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <Text style={styles.title}>Add a contact</Text>
        <Text style={styles.subtitle}>Scan their QR code, photograph their business card, or type it in.</Text>

        {!form && (
          <>
            {!permission ? null : permission.granted ? (
              <View style={styles.cameraWrap}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={onScanned}
                />
                <View pointerEvents="none" style={styles.frame} />
              </View>
            ) : (
              <View style={styles.permissionCard}>
                <Text style={styles.helper}>Ghosty needs the camera to read QR codes.</Text>
                {permission.canAskAgain ? (
                  <PrimaryButton label="Allow camera" onPress={() => requestPermission()} />
                ) : (
                  <PrimaryButton label="Open Settings" onPress={() => Linking.openSettings().catch(() => undefined)} />
                )}
              </View>
            )}
            <View style={styles.cardBlock}>
              <View style={styles.cardHeader}>
                <IdCard size={18} color={colors.amber} />
                <Text style={styles.cardTitle}>Business card</Text>
              </View>
              {readingCard ? (
                <View style={styles.reading} testID="reading-card">
                  <ActivityIndicator color={colors.amber} />
                  <Text style={styles.helper}>Reading the card…</Text>
                </View>
              ) : (
                <View style={styles.cardButtons}>
                  <Pressable
                    style={styles.cardButton}
                    onPress={() => readBusinessCard('camera')}
                    accessibilityRole="button"
                    testID="card-take-photo"
                  >
                    <Camera size={16} color={colors.text} />
                    <Text style={styles.cardButtonText}>Take a photo</Text>
                  </Pressable>
                  <Pressable
                    style={styles.cardButton}
                    onPress={() => readBusinessCard('library')}
                    accessibilityRole="button"
                    testID="card-choose-photo"
                  >
                    <ImageIcon size={16} color={colors.text} />
                    <Text style={styles.cardButtonText}>Choose a photo</Text>
                  </Pressable>
                </View>
              )}
            </View>
            <ErrorText>{scanError}</ErrorText>
            <Pressable
              style={styles.manual}
              onPress={() => {
                setVia('qr');
                setUncertain([]);
                setForm({ ...EMPTY });
              }}
              accessibilityRole="button"
              testID="enter-manually"
            >
              <Keyboard size={16} color={colors.amber} />
              <Text style={styles.manualText}>Enter details instead</Text>
            </Pressable>
          </>
        )}

        {form && (
          <View style={styles.form}>
            {via === 'card' && (
              <Text style={styles.cardNotice} testID="card-read-notice">
                Read from the card. Check the details
                {uncertain.length ? `, especially ${uncertain.join(', ')}` : ''} before adding.
              </Text>
            )}
            <LabeledInput label="Name" testID="qr-name" value={form.name} onChangeText={set('name')} autoComplete="off" />
            <LabeledInput label="Role" testID="qr-role" value={form.title} onChangeText={set('title')} />
            <LabeledInput label="Company" testID="qr-company" value={form.company} onChangeText={set('company')} />
            <LabeledInput
              label="Email"
              testID="qr-email"
              value={form.email}
              onChangeText={set('email')}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <LabeledInput label="LinkedIn or website" value={form.url} onChangeText={set('url')} autoCapitalize="none" />
            <LabeledInput
              label="What did you talk about? (optional)"
              testID="qr-conversation"
              value={conversation}
              onChangeText={setConversation}
              multiline
              placeholder="A sentence or two helps Ghosty score them and draft your follow-up."
            />
            <ErrorText>{error}</ErrorText>
            <PrimaryButton label="Add contact" onPress={save} loading={saving} />
            <SecondaryButton
              label="Scan again"
              onPress={() => {
                handled.current = false;
                setForm(null);
                setConversation('');
                setUncertain([]);
              }}
            />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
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
    paddingBottom: 60,
    gap: 16
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start'
  },
  backText: {
    color: colors.text,
    fontWeight: '800'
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
  cameraWrap: {
    height: 320,
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.black,
    alignItems: 'center',
    justifyContent: 'center'
  },
  camera: {
    ...StyleSheet.absoluteFillObject
  },
  frame: {
    width: 200,
    height: 200,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: colors.amber
  },
  permissionCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12
  },
  helper: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20
  },
  manual: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8
  },
  manualText: {
    color: colors.amber,
    fontWeight: '900'
  },
  form: {
    gap: 14
  },
  cardBlock: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  cardTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900'
  },
  cardButtons: {
    flexDirection: 'row',
    gap: 10
  },
  cardButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft
  },
  cardButtonText: {
    color: colors.text,
    fontWeight: '800'
  },
  reading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 46
  },
  cardNotice: {
    color: colors.amber,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700'
  }
});
