// The follow-up draft for one contact. This is where the two-tap capture lands,
// so anything the AI was unsure about is flagged here before sending.

import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, ArrowLeft, UserRound } from 'lucide-react-native';

import { EditContactModal } from '../components/ContactCard/EditContactModal';
import { DraftMessage } from '../components/FollowUp/DraftMessage';
import { SecondaryButton } from '../components/ui';
import { useAppNavigation, useAppRoute } from '../navigation/types';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';

export function DraftScreen() {
  const navigation = useAppNavigation();
  const { params } = useAppRoute<'Draft'>();
  const contact = useGhostyStore((state) => state.contacts.find((item) => item.id === params.contactId));
  const [editing, setEditing] = useState(false);

  if (!contact) {
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={styles.subtitle}>This contact no longer exists.</Text>
        <SecondaryButton label="Back" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <Pressable onPress={() => navigation.goBack()} style={styles.iconButton} accessibilityLabel="Back">
            <ArrowLeft size={21} color={colors.text} />
          </Pressable>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>Draft Message</Text>
            <Text style={styles.subtitle} numberOfLines={1} testID="draft-subtitle">
              {[contact.name, contact.role, contact.company].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Pressable
            onPress={() => navigation.navigate('ContactDetail', { contactId: contact.id })}
            style={styles.iconButton}
            accessibilityLabel="Contact details and score"
          >
            <UserRound size={20} color={colors.amber} />
          </Pressable>
        </View>

        {contact.uncertainFields.length > 0 && (
          <Pressable style={styles.unsureBanner} onPress={() => setEditing(true)} accessibilityRole="button">
            <AlertTriangle size={18} color={colors.amber} />
            <Text style={styles.unsureText}>
              Check before sending: Ghosty wasn’t sure about the {contact.uncertainFields.join(', ')}. Tap to review.
            </Text>
          </Pressable>
        )}

        <DraftMessage key={contact.id} contact={contact} />
      </ScrollView>

      {editing && <EditContactModal contact={contact} onClose={() => setEditing(false)} />}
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
    gap: 20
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
  titleBlock: {
    flex: 1,
    minWidth: 0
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
  unsureBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft,
    padding: 12
  },
  unsureText: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700'
  }
});
