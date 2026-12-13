// Correct a contact's details. Saving re-scores the contact, clears the
// "unsure" flags and offers to rewrite the drafts with the new details.

import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { X } from 'lucide-react-native';

import { IntentTagPicker } from './IntentTagPicker';
import { ErrorText, LabeledInput, PrimaryButton } from '../ui';
import { useGhostyStore } from '../../store/useGhostyStore';
import { colors } from '../../theme/colors';
import { Contact } from '../../types';

export function EditContactModal({ contact, onClose }: { contact: Contact; onClose: () => void }) {
  const updateContact = useGhostyStore((state) => state.updateContact);
  const generateDrafts = useGhostyStore((state) => state.generateDrafts);
  const hasDrafts = useGhostyStore((state) => Boolean(state.followUps[contact.id]?.drafts.linkedin));

  const [form, setForm] = useState({
    name: contact.name,
    role: contact.role,
    company: contact.company,
    email: contact.email,
    linkedin: contact.linkedin,
    followUpDate: contact.followUpDate ?? '',
    intentTag: contact.intentTag
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: Exclude<keyof typeof form, 'intentTag'>) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const unsure = new Set(contact.uncertainFields);
  const flag = (field: string, label: string) => (unsure.has(field) ? `${label} · check this` : label);

  const save = async () => {
    if (!form.name.trim()) {
      setError('Name is required.');
      return;
    }
    const date = form.followUpDate.trim();
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) {
      setError('Write the follow-up date as YYYY-MM-DD, or leave it blank.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateContact(contact.id, { ...form, followUpDate: date || null });
      const identityChanged =
        form.name.trim() !== contact.name || form.company.trim() !== contact.company || form.role.trim() !== contact.role;
      onClose();
      if (identityChanged && hasDrafts) {
        Alert.alert('Update the drafts too?', 'Rewrite the follow-up drafts with the corrected details.', [
          { text: 'Keep drafts', style: 'cancel' },
          {
            text: 'Rewrite',
            onPress: () =>
              generateDrafts(contact.id).catch((draftError: unknown) =>
                Alert.alert('Drafts not updated', draftError instanceof Error ? draftError.message : 'Try again.')
              )
          }
        ]);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Contact details</Text>
            <Pressable onPress={onClose} accessibilityLabel="Close">
              <X size={20} color={colors.text} />
            </Pressable>
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {unsure.size > 0 && (
              <Text style={styles.unsure}>
                Ghosty wasn’t sure about: {contact.uncertainFields.join(', ')}. Saving marks everything as checked.
              </Text>
            )}
            <LabeledInput label={flag('name', 'Name')} value={form.name} onChangeText={set('name')} />
            <LabeledInput label={flag('role', 'Role')} value={form.role} onChangeText={set('role')} />
            <LabeledInput label={flag('company', 'Company')} value={form.company} onChangeText={set('company')} />
            <LabeledInput
              label={flag('email', 'Email')}
              value={form.email}
              onChangeText={set('email')}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <LabeledInput label="LinkedIn" value={form.linkedin} onChangeText={set('linkedin')} autoCapitalize="none" />
            <LabeledInput
              label={flag('followUpDate', 'Follow up by (YYYY-MM-DD)')}
              value={form.followUpDate}
              onChangeText={set('followUpDate')}
              placeholder="Leave blank for 2 days after meeting"
            />
            <Text style={styles.label}>Relationship</Text>
            <IntentTagPicker value={form.intentTag} onChange={(intentTag) => setForm((current) => ({ ...current, intentTag }))} />
            <ErrorText>{error}</ErrorText>
          </ScrollView>
          <PrimaryButton label="Save and re-score" onPress={save} loading={saving} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    justifyContent: 'space-between'
  },
  title: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '900'
  },
  body: {
    gap: 14,
    paddingBottom: 8
  },
  unsure: {
    color: colors.amber,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700'
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase'
  }
});
