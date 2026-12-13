import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { CheckCircle2, Copy, Send, Sparkles } from 'lucide-react-native';

import { ErrorText, PrimaryButton } from '../ui';
import { rewriteDraft } from '../../services/ai';
import { useGhostyStore } from '../../store/useGhostyStore';
import { colors } from '../../theme/colors';
import { Contact, DraftMessages, DraftType, RewriteMode } from '../../types';

const tabs: Array<{ value: DraftType; label: string }> = [
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'email', label: 'Email' },
  { value: 'coverLetter', label: 'Cover Letter' }
];

const quickActions: Array<{ key: RewriteMode; label: string }> = [
  { key: 'shorter', label: 'Make shorter' },
  { key: 'formal', label: 'More formal' },
  { key: 'skill', label: 'Add skill highlight' }
];

const EMPTY: DraftMessages = { linkedin: '', email: '', coverLetter: '' };

export function DraftMessage({ contact }: { contact: Contact }) {
  const followUp = useGhostyStore((state) => state.followUps[contact.id]);
  const profile = useGhostyStore((state) => state.profile);
  const generateDrafts = useGhostyStore((state) => state.generateDrafts);
  const saveDraft = useGhostyStore((state) => state.saveDraft);
  const markSent = useGhostyStore((state) => state.markSent);

  const [activeTab, setActiveTab] = useState<DraftType>('linkedin');
  const [drafts, setDrafts] = useState<DraftMessages>(followUp?.drafts ?? EMPTY);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<RewriteMode | 'generate' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeDraft = drafts[activeTab];
  const hasDrafts = Boolean(drafts.linkedin || drafts.email || drafts.coverLetter);
  const sent = followUp?.status === 'sent';

  // Pick up drafts generated or saved elsewhere (e.g. right after a capture).
  useEffect(() => {
    if (followUp?.drafts) setDrafts(followUp.drafts);
  }, [followUp?.drafts]);

  const actionLabel = useMemo(
    () => (activeTab === 'linkedin' ? 'Copy & open LinkedIn' : activeTab === 'email' ? 'Open in Mail' : 'Copy cover letter'),
    [activeTab]
  );

  const persist = (channel: DraftType, text: string) => {
    if (followUp?.drafts[channel] === text) return;
    saveDraft(contact.id, channel, text).catch((saveError: unknown) =>
      setError(saveError instanceof Error ? saveError.message : 'Could not save the draft.')
    );
  };

  const generate = async () => {
    setBusy('generate');
    setError(null);
    try {
      await generateDrafts(contact.id);
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : 'Could not write drafts.');
    } finally {
      setBusy(null);
    }
  };

  const applyQuickAction = async (mode: RewriteMode) => {
    if (busy || !activeDraft.trim()) return;
    setBusy(mode);
    setError(null);
    try {
      const text = await rewriteDraft({ draft: activeDraft, mode, channel: activeTab, contact, profile });
      setDrafts((existing) => ({ ...existing, [activeTab]: text }));
      persist(activeTab, text);
    } catch (rewriteError) {
      setError(rewriteError instanceof Error ? rewriteError.message : 'The rewrite failed.');
    } finally {
      setBusy(null);
    }
  };

  const confirmSent = (channel: DraftType) => {
    Alert.alert('Did you send it?', 'Ghosty will mark this follow-up as done and take it out of your queue.', [
      { text: 'Not yet', style: 'cancel' },
      {
        text: 'Yes, mark sent',
        onPress: () => {
          setBusy('send');
          markSent(contact.id, channel)
            .catch((sendError: unknown) => setError(sendError instanceof Error ? sendError.message : 'Could not update.'))
            .finally(() => setBusy(null));
        }
      }
    ]);
  };

  const send = async () => {
    persist(activeTab, activeDraft);
    await Clipboard.setStringAsync(activeDraft);
    if (activeTab === 'email') {
      const subject = encodeURIComponent('Following up on our conversation');
      const body = encodeURIComponent(activeDraft);
      await Linking.openURL(`mailto:${contact.email}?subject=${subject}&body=${body}`).catch(() =>
        setError('No mail app is set up. The email was copied instead.')
      );
    } else if (activeTab === 'linkedin') {
      const url = contact.linkedin
        ? /^https?:/i.test(contact.linkedin)
          ? contact.linkedin
          : `https://${contact.linkedin}`
        : `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${contact.name} ${contact.company}`)}`;
      await Linking.openURL(url).catch(() => undefined);
    } else {
      setCopied(true);
      setTimeout(() => setCopied(false), 1300);
    }
    confirmSent(activeTab);
  };

  const copyDraft = async () => {
    await Clipboard.setStringAsync(activeDraft);
    setCopied(true);
    setTimeout(() => setCopied(false), 1300);
  };

  if (!hasDrafts) {
    return (
      <View style={styles.card}>
        <Text style={styles.aiLabel}>No drafts yet</Text>
        <Text style={styles.input}>
          Ghosty writes a LinkedIn note, an email and a cover letter from what you captured about {contact.name}.
        </Text>
        <ErrorText>{error}</ErrorText>
        <PrimaryButton
          label="Write my follow-ups"
          icon={<Sparkles size={18} color={colors.black} />}
          onPress={generate}
          loading={busy === 'generate'}
        />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {sent && (
        <View style={styles.sentBanner}>
          <CheckCircle2 size={18} color={colors.teal} />
          <Text style={styles.sentText}>
            Sent{followUp?.sentAt ? ` on ${new Date(followUp.sentAt).toLocaleDateString()}` : ''}
          </Text>
        </View>
      )}

      <View style={styles.tabs}>
        {tabs.map((tab) => (
          <Pressable key={tab.value} onPress={() => setActiveTab(tab.value)} style={styles.tab}>
            <Text style={[styles.tabText, activeTab === tab.value && styles.activeTabText]}>{tab.label}</Text>
            {activeTab === tab.value && <View style={styles.activeLine} />}
          </Pressable>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.aiLabel}>AI Draft - tap to edit</Text>
        <TextInput
          value={activeDraft}
          onChangeText={(value) => setDrafts((existing) => ({ ...existing, [activeTab]: value }))}
          onEndEditing={() => persist(activeTab, activeDraft)}
          multiline
          style={styles.input}
          placeholderTextColor={colors.textMuted}
          textAlignVertical="top"
        />
      </View>

      <View style={styles.quickActions}>
        {quickActions.map((action) => (
          <Pressable
            key={action.key}
            style={[styles.quickPill, busy === action.key && styles.quickPillActive]}
            onPress={() => applyQuickAction(action.key)}
            disabled={busy !== null}
          >
            {busy === action.key ? (
              <ActivityIndicator size="small" color={colors.amber} />
            ) : (
              <Text style={[styles.quickPillText, busy !== null && styles.quickPillDisabled]}>{action.label}</Text>
            )}
          </Pressable>
        ))}
        <Pressable style={styles.quickPill} onPress={generate} disabled={busy !== null}>
          {busy === 'generate' ? (
            <ActivityIndicator size="small" color={colors.amber} />
          ) : (
            <Text style={[styles.quickPillText, busy !== null && styles.quickPillDisabled]}>Rewrite all</Text>
          )}
        </Pressable>
      </View>

      <ErrorText>{error}</ErrorText>

      <View style={styles.bottomActions}>
        <Pressable style={styles.copyButton} onPress={copyDraft}>
          <Copy size={18} color={colors.text} />
          <Text style={styles.copyText}>{copied ? 'Copied' : 'Copy'}</Text>
        </Pressable>
        <Pressable style={styles.sendButton} onPress={send} disabled={busy !== null || !activeDraft.trim()}>
          {busy === 'send' ? (
            <ActivityIndicator color={colors.black} />
          ) : (
            <>
              <Send size={18} color={colors.black} />
              <Text style={styles.sendText}>{actionLabel}</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(20,184,166,0.28)',
    backgroundColor: colors.tealSoft,
    padding: 12
  },
  sentText: {
    color: colors.teal,
    fontWeight: '900'
  },
  wrap: {
    gap: 16
  },
  tabs: {
    flexDirection: 'row',
    gap: 18
  },
  tab: {
    gap: 7
  },
  tabText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '800'
  },
  activeTabText: {
    color: colors.text
  },
  activeLine: {
    height: 2,
    borderRadius: 999,
    backgroundColor: colors.amber
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 10
  },
  aiLabel: {
    color: colors.amber,
    fontSize: 11,
    fontWeight: '900',
    textTransform: 'uppercase'
  },
  input: {
    minHeight: 220,
    color: colors.text,
    fontSize: 15,
    lineHeight: 23,
    padding: 0
  },
  quickActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  quickPill: {
    minHeight: 34,
    backgroundColor: colors.grayChip,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  quickPillActive: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.amberSoft
  },
  quickPillText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700'
  },
  quickPillDisabled: {
    opacity: 0.4
  },
  bottomActions: {
    flexDirection: 'row',
    gap: 12
  },
  copyButton: {
    width: 104,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.grayChip,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8
  },
  copyText: {
    color: colors.text,
    fontWeight: '800'
  },
  sendButton: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8
  },
  sendText: {
    color: colors.black,
    fontWeight: '900'
  }
});
