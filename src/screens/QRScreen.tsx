import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft, Share2 } from 'lucide-react-native';

import { ContactQr } from '../components/ContactQr';
import { buildShareText } from '../services/qr';
import { useAppNavigation } from '../navigation/types';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';

export function QRScreen() {
  const navigation = useAppNavigation();
  const profile = useGhostyStore((state) => state.profile);
  if (!profile) return null;

  const subtitle = [profile.title, profile.school].filter(Boolean).join(' · ');

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable style={styles.back} onPress={() => navigation.goBack()} accessibilityLabel="Back">
        <ArrowLeft size={20} color={colors.text} />
        <Text style={styles.backText}>Back</Text>
      </Pressable>
      <View style={styles.header}>
        <Text style={styles.title}>Ghosty QR</Text>
        <Text style={styles.subtitle}>Swap identity first, capture context after.</Text>
      </View>

      <View style={styles.qrCard}>
        <Text style={styles.cardLabel}>Your contact code</Text>
        <ContactQr profile={profile} size={222} />
        <Text style={styles.profile}>{profile.name}</Text>
        {subtitle ? <Text style={styles.meta}>{subtitle}</Text> : null}
        {profile.linkedin ? <Text style={styles.handle}>{profile.linkedin}</Text> : null}
        <Pressable
          style={styles.shareButton}
          onPress={() => Share.share({ message: buildShareText(profile) }).catch(() => undefined)}
        >
          <Share2 size={16} color={colors.amber} />
          <Text style={styles.shareText}>Share as text</Text>
        </Pressable>
      </View>

      <View style={styles.helpCard}>
        <Text style={styles.helpTitle}>How it works</Text>
        <Text style={styles.helpText}>
          Anyone can point their phone camera at this code to save your name, email and link as a contact. To add
          someone else, tap the scan button on the Capture screen and point it at their code, or photograph their business card.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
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
  screen: {
    flex: 1,
    backgroundColor: colors.background
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 56,
    paddingBottom: 60,
    gap: 22
  },
  header: {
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
  qrCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: 20,
    alignItems: 'center',
    gap: 12
  },
  cardLabel: {
    color: colors.amber,
    fontSize: 12,
    textTransform: 'uppercase',
    fontWeight: '900',
    alignSelf: 'flex-start'
  },
  profile: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    textAlign: 'center'
  },
  meta: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center'
  },
  handle: {
    color: colors.teal,
    fontWeight: '900'
  },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft
  },
  shareText: {
    color: colors.amber,
    fontWeight: '900'
  },
  helpCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 8
  },
  helpTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900'
  },
  helpText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21
  }
});
