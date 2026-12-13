import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View
} from 'react-native';
import { Bell, FileText, Link, LogOut, PenLine, QrCode, ShieldCheck, Sparkles, Target, X } from 'lucide-react-native';

import { ErrorText, LabeledInput, PrimaryButton, splitList } from '../components/ui';
import { clearStartupSamples, loadStartupSamples, showDiagnostics, StartupSample } from '../lib/monitoring';
import { supabase } from '../lib/supabase';
import { useAppNavigation } from '../navigation/types';
import { sendTestReminder, useReminderStore } from '../notifications/reminders';
import { useNetworkStore } from '../offline/useNetworkStore';
import { getLiveSyncStatus, lastLiveChangeAt, liveSyncLatencies, LiveSyncStatus, onLiveSyncStatus } from '../sync/liveSync';
import { useQueueStore } from '../store/useQueueStore';
import { ProfilePatch } from '../services/db';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';
import { ProfileTab, UserProfile } from '../types';

const profileTabs: Array<{ value: ProfileTab; label: string }> = [
  { value: 'bio', label: 'Bio' },
  { value: 'resume', label: 'Resume' },
  { value: 'urls', label: 'URLs' },
  { value: 'skills', label: 'Skills' }
];

export function ProfileScreen() {
  const profile = useGhostyStore((state) => state.profile);
  const saveProfile = useGhostyStore((state) => state.saveProfile);
  const [activeTab, setActiveTab] = useState<ProfileTab>('bio');
  const navigation = useAppNavigation();
  const [editOpen, setEditOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initials = useMemo(
    () =>
      (profile?.name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase() || '?',
    [profile?.name]
  );

  if (!profile) return null;

  const save = async (patch: ProfilePatch) => {
    setError(null);
    try {
      await saveProfile(patch);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
      throw saveError;
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <View style={styles.smallAvatar}>
            <Text style={styles.smallAvatarText}>{initials}</Text>
          </View>
          <Text style={styles.brand}>Ghosty</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            style={styles.signOut}
            onPress={() => supabase.auth.signOut()}
          >
            <LogOut size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        <View style={styles.profileCard}>
          <View style={styles.cover} />
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials[0]}</Text>
          </View>
          <Text style={styles.name}>{profile.name}</Text>
          {profile.title ? <Text style={styles.title}>{profile.title}</Text> : null}
          {profile.school ? <Text style={styles.meta}>{profile.school}</Text> : null}
          {profile.linkedin ? <Text style={styles.linkedIn}>{profile.linkedin}</Text> : null}
          <Text style={styles.roleBadge}>{profile.accountRole}</Text>

          <Pressable style={styles.outlineButton} onPress={() => setEditOpen(true)}>
            <PenLine size={18} color={colors.amber} />
            <Text style={styles.outlineText}>Edit Profile</Text>
          </Pressable>
          <Pressable style={styles.primaryButton} onPress={() => navigation.navigate('QR')}>
            <QrCode size={18} color={colors.black} />
            <Text style={styles.primaryText}>Show My QR</Text>
          </Pressable>
        </View>

        <ErrorText>{error}</ErrorText>

        <View style={styles.tabs}>
          {profileTabs.map((tab) => (
            <Pressable key={tab.value} onPress={() => setActiveTab(tab.value)} style={styles.tabButton}>
              <Text style={[styles.tabText, activeTab === tab.value && styles.tabTextActive]}>{tab.label}</Text>
              {activeTab === tab.value && <View style={styles.activeLine} />}
            </Pressable>
          ))}
        </View>

        {activeTab === 'bio' && (
          <Section icon={<Sparkles size={20} color={colors.teal} />} title="Career Summary" subtitle="What Ghosty optimizes your network for">
            <Field label="Career goal" value={profile.careerGoal || 'Not set yet. Tap Edit Profile.'} />
            <Field label="Expected graduation" value={profile.graduation || 'Not set'} />
            {profile.bio ? <Text style={styles.bioText}>{profile.bio}</Text> : null}
            <PrivacyNote />
          </Section>
        )}

        {activeTab === 'resume' && (
          <ResumeSection profile={profile} onSave={(resumeSummary) => save({ resumeSummary })} />
        )}

        {activeTab === 'urls' && <LinksSection profile={profile} onSave={(links) => save({ links })} />}

        <RemindersCard />

        {showDiagnostics && <DeveloperSection />}

        {activeTab === 'skills' && (
          <SkillsSection
            profile={profile}
            onSaveSkills={(skills) => save({ skills })}
            onSaveRoles={(targetRoles) => save({ targetRoles })}
          />
        )}
      </ScrollView>

      {editOpen && (
        <EditProfileModal
          profile={profile}
          onClose={() => setEditOpen(false)}
          onSave={async (patch) => {
            await save(patch);
            setEditOpen(false);
          }}
        />
      )}
    </View>
  );
}

function ResumeSection({ profile, onSave }: { profile: UserProfile; onSave: (value: string) => Promise<void> }) {
  const [value, setValue] = useState(profile.resumeSummary);
  const [saving, setSaving] = useState(false);
  const dirty = value.trim() !== profile.resumeSummary;

  return (
    <Section
      icon={<FileText size={20} color={colors.teal} />}
      title="Resume highlights"
      subtitle="The AI quotes these in follow-ups and cover letters. Paste your strongest bullets."
    >
      <TextInput
        value={value}
        onChangeText={setValue}
        multiline
        placeholder="e.g. Built a real-time transit app used by 2,000 students…"
        placeholderTextColor={colors.textMuted}
        style={[styles.inlineInput, styles.multiline]}
        textAlignVertical="top"
      />
      <PrimaryButton
        label={dirty ? 'Save highlights' : 'Saved'}
        disabled={!dirty}
        loading={saving}
        onPress={async () => {
          setSaving(true);
          await onSave(value.trim()).catch(() => undefined);
          setSaving(false);
        }}
      />
    </Section>
  );
}

function LinksSection({
  profile,
  onSave
}: {
  profile: UserProfile;
  onSave: (links: UserProfile['links']) => Promise<void>;
}) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');

  const add = () => {
    const value = url.trim();
    if (!value) return;
    onSave([...profile.links, { label: label.trim() || 'Link', value }])
      .then(() => {
        setLabel('');
        setUrl('');
      })
      .catch(() => undefined);
  };

  return (
    <Section icon={<Link size={20} color={colors.teal} />} title="URLs" subtitle="Public links to share with people you meet">
      {profile.links.map((link, index) => (
        <View key={`${link.label}-${link.value}-${index}`} style={styles.rowCard}>
          <Link size={18} color={colors.amber} />
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>{link.label}</Text>
            <Text style={styles.rowMeta}>{link.value}</Text>
          </View>
          <Pressable
            accessibilityLabel={`Remove ${link.label}`}
            onPress={() => onSave(profile.links.filter((_, i) => i !== index)).catch(() => undefined)}
          >
            <X size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      ))}
      <TextInput
        value={label}
        onChangeText={setLabel}
        placeholder="Label (e.g. GitHub)"
        placeholderTextColor={colors.textMuted}
        style={styles.inlineInput}
      />
      <View style={styles.inlineInputRow}>
        <TextInput
          value={url}
          onChangeText={setUrl}
          placeholder="https://…"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          keyboardType="url"
          style={styles.inlineInput}
        />
        <Pressable style={styles.smallButton} onPress={add}>
          <Text style={styles.smallButtonText}>Add</Text>
        </Pressable>
      </View>
    </Section>
  );
}

function SkillsSection({
  profile,
  onSaveSkills,
  onSaveRoles
}: {
  profile: UserProfile;
  onSaveSkills: (skills: string[]) => Promise<void>;
  onSaveRoles: (roles: string[]) => Promise<void>;
}) {
  return (
    <>
      <Section icon={<Sparkles size={20} color={colors.teal} />} title="Skills & Expertise" subtitle="Used by “Add skill highlight” and network matching">
        <ChipEditor items={profile.skills} placeholder="Add a skill (e.g. SQL)" onChange={onSaveSkills} />
      </Section>
      <Section icon={<Target size={20} color={colors.teal} />} title="Target roles" subtitle="Contacts in these roles score higher for career relevance">
        <ChipEditor items={profile.targetRoles} placeholder="Add a role (e.g. ML Engineer)" onChange={onSaveRoles} />
      </Section>
    </>
  );
}

function ChipEditor({
  items,
  placeholder,
  onChange
}: {
  items: string[];
  placeholder: string;
  onChange: (items: string[]) => Promise<void>;
}) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const update = async (next: string[]) => {
    setBusy(true);
    await onChange(next).catch(() => undefined);
    setBusy(false);
  };

  const add = async () => {
    const additions = splitList(input).filter((item) => !items.includes(item));
    if (!additions.length) return;
    await update([...items, ...additions]);
    setInput('');
  };

  return (
    <>
      <View style={styles.skillWrap}>
        {items.map((item) => (
          <Pressable
            key={item}
            accessibilityLabel={`Remove ${item}`}
            style={styles.skillChip}
            onPress={() => update(items.filter((existing) => existing !== item))}
          >
            <Text style={styles.skillChipText}>{item}</Text>
            <X size={13} color={colors.amber} />
          </Pressable>
        ))}
        {!items.length && <Text style={styles.rowMeta}>Nothing added yet.</Text>}
      </View>
      <View style={styles.inlineInputRow}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          onSubmitEditing={add}
          style={styles.inlineInput}
        />
        <Pressable style={styles.smallButton} onPress={add} disabled={busy}>
          {busy ? <ActivityIndicator color={colors.black} /> : <Text style={styles.smallButtonText}>Add</Text>}
        </Pressable>
      </View>
    </>
  );
}

/** Development builds only: tools for testing offline behaviour. */
/** Turn follow-up reminders on or off for this phone. */
function RemindersCard() {
  const enabled = useReminderStore((state) => state.enabled);
  const blocked = useReminderStore((state) => state.blocked);
  const setEnabled = useReminderStore((state) => state.setEnabled);
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.settingCard}>
      <View style={styles.devRow}>
        <Bell size={18} color={colors.amber} />
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Follow-up reminders</Text>
          <Text style={styles.rowMeta}>
            A notification at 9 AM on each follow-up’s due day, and one daily nudge while any are overdue.
          </Text>
        </View>
        <Switch
          testID="reminders-switch"
          accessibilityLabel="Follow-up reminders"
          value={enabled}
          disabled={busy}
          onValueChange={(value) => {
            setBusy(true);
            setEnabled(value).finally(() => setBusy(false));
          }}
          trackColor={{ true: colors.amber, false: colors.grayChip }}
        />
      </View>
      {blocked && (
        <Text style={styles.blockedText}>
          Notifications are turned off for this app. Turn them on in Settings › Notifications, then try again.
        </Text>
      )}
    </View>
  );
}

function useLiveSyncStatus() {
  const [status, setStatus] = useState<LiveSyncStatus>(getLiveSyncStatus());
  const [, tick] = useState(0);
  useEffect(() => onLiveSyncStatus(setStatus), []);
  useEffect(() => {
    const timer = setInterval(() => tick((value) => value + 1), 5000);
    return () => clearInterval(timer);
  }, []);
  return status;
}

function DeveloperSection() {
  const liveSync = useLiveSyncStatus();
  const lastChange = lastLiveChangeAt();
  const latencies = liveSyncLatencies();
  const topContact = useGhostyStore((state) => state.contacts.find((contact) => !contact.followedUpAt));
  const [testSent, setTestSent] = useState(false);
  const simulateOffline = useNetworkStore((state) => state.simulateOffline);
  const connected = useNetworkStore((state) => state.connected);
  const setSimulateOffline = useNetworkStore((state) => state.setSimulateOffline);
  const pending = useQueueStore((state) => state.items.filter((item) => item.stage !== 'done').length);
  return (
    <View style={styles.devCard}>
      <Text style={styles.fieldLabel}>Developer</Text>
      <View style={styles.devRow}>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Simulate offline</Text>
          <Text style={styles.rowMeta}>
            Network: {connected ? 'connected' : 'offline'} · {pending} capture{pending === 1 ? '' : 's'} waiting to sync
          </Text>
        </View>
        <Switch
          testID="simulate-offline"
          accessibilityLabel="Simulate offline"
          value={simulateOffline}
          onValueChange={setSimulateOffline}
          trackColor={{ true: colors.amber, false: colors.grayChip }}
        />
      </View>
      <View style={styles.devRow}>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Live sync</Text>
          <Text style={styles.rowMeta} testID="live-sync-status">
            {liveSync === 'live' ? 'Connected' : liveSync === 'connecting' ? 'Connecting…' : liveSync === 'offline' ? 'Paused while offline' : 'Off'}
            {lastChange ? ` · last change ${timeAgo(lastChange)}` : ''}
            {latencies.length ? ` · median ${median([...latencies])} ms from server to phone over ${latencies.length}` : ''}
          </Text>
        </View>
      </View>
      <View style={styles.devRow}>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Test reminder</Text>
          <Text style={styles.rowMeta}>{testSent ? 'Sent. It arrives in 5 seconds.' : 'Fires a sample follow-up reminder in 5 seconds.'}</Text>
        </View>
        <Pressable
          onPress={() => sendTestReminder(topContact).then(() => setTestSent(true))}
          accessibilityRole="button"
          accessibilityLabel="Send test reminder"
          testID="send-test-reminder"
        >
          <Text style={styles.devAction}>Send</Text>
        </Pressable>
      </View>
      <StartupTimes />
    </View>
  );
}

function timeAgo(at: number) {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

/** Startup times measured on this phone (JS start → first usable screen), newest first. */
function StartupTimes() {
  const [samples, setSamples] = useState<StartupSample[]>([]);
  useEffect(() => {
    loadStartupSamples().then(setSamples);
  }, []);
  const latest = samples[0];
  const sameKind = samples.filter((sample) => latest && sample.bundle === latest.bundle && sample.screen === latest.screen);
  return (
    <View style={styles.devRow}>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>Startup time</Text>
        {latest ? (
          <Text style={styles.rowMeta} testID="startup-times">
            Last {latest.ms} ms · median {median(sameKind.map((sample) => sample.ms))} ms over {sameKind.length} start
            {sameKind.length === 1 ? '' : 's'} ({latest.bundle} bundle, to {latest.screen})
          </Text>
        ) : (
          <Text style={styles.rowMeta}>Not measured yet. Restart Ghosty to record one.</Text>
        )}
      </View>
      {samples.length > 0 && (
        <Pressable
          onPress={() => clearStartupSamples().then(() => setSamples([]))}
          accessibilityRole="button"
          accessibilityLabel="Clear startup times"
        >
          <X size={18} color={colors.textMuted} />
        </Pressable>
      )}
    </View>
  );
}

function Section({
  icon,
  title,
  subtitle,
  children
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        {icon}
        <View style={styles.rowBody}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSubtitle}>{subtitle}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value}</Text>
    </View>
  );
}

function PrivacyNote() {
  return (
    <View style={styles.rowCard}>
      <ShieldCheck size={18} color={colors.teal} />
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>Private by default</Text>
        <Text style={styles.rowMeta}>
          Only your account can read your contacts and notes. Voice recordings are transcribed, then deleted.
        </Text>
      </View>
    </View>
  );
}

function EditProfileModal({
  profile,
  onClose,
  onSave
}: {
  profile: UserProfile;
  onClose: () => void;
  onSave: (patch: ProfilePatch) => Promise<void>;
}) {
  const [draft, setDraft] = useState({
    name: profile.name,
    title: profile.title,
    school: profile.school,
    linkedin: profile.linkedin,
    graduation: profile.graduation,
    careerGoal: profile.careerGoal,
    bio: profile.bio
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof draft) => (value: string) => setDraft((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    if (!draft.name.trim()) {
      setError('Name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])) as ProfilePatch
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.editSheet}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Edit Profile</Text>
            <Pressable onPress={onClose} accessibilityLabel="Close">
              <X size={20} color={colors.text} />
            </Pressable>
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.editFields} keyboardShouldPersistTaps="handled">
            <LabeledInput label="Name" value={draft.name} onChangeText={set('name')} />
            <LabeledInput label="Title" value={draft.title} onChangeText={set('title')} />
            <LabeledInput label="School or company" value={draft.school} onChangeText={set('school')} />
            <LabeledInput label="LinkedIn" value={draft.linkedin} onChangeText={set('linkedin')} autoCapitalize="none" />
            <LabeledInput label="Expected graduation" value={draft.graduation} onChangeText={set('graduation')} />
            <LabeledInput label="Career goal" value={draft.careerGoal} onChangeText={set('careerGoal')} multiline />
            <LabeledInput label="Bio" value={draft.bio} onChangeText={set('bio')} multiline />
          </ScrollView>
          <ErrorText>{error}</ErrorText>
          <PrimaryButton label="Save Profile" onPress={submit} loading={saving} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  devCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    padding: 14,
    gap: 10
  },
  devRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  devAction: {
    color: colors.amber,
    fontWeight: '900'
  },
  settingCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10
  },
  blockedText: {
    color: colors.red,
    fontSize: 12,
    lineHeight: 18
  },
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
    paddingTop: 50,
    paddingBottom: 124,
    gap: 18
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  smallAvatar: {
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: colors.amberSoft,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center'
  },
  smallAvatarText: {
    color: colors.amber,
    fontWeight: '900'
  },
  brand: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900'
  },
  signOut: {
    width: 40,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  roleBadge: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'capitalize'
  },
  profileCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 10,
    alignItems: 'center',
    overflow: 'hidden'
  },
  cover: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 110,
    backgroundColor: colors.amberSoft
  },
  avatar: {
    width: 104,
    height: 104,
    borderRadius: 999,
    backgroundColor: colors.amber,
    borderWidth: 5,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 50
  },
  avatarText: {
    color: colors.black,
    fontSize: 42,
    fontWeight: '900'
  },
  name: {
    color: colors.text,
    fontSize: 25,
    fontWeight: '900',
    marginTop: 8,
    textAlign: 'center'
  },
  title: {
    color: colors.amber,
    fontSize: 16,
    fontWeight: '900',
    textAlign: 'center'
  },
  meta: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700'
  },
  linkedIn: {
    color: colors.teal,
    fontSize: 13,
    fontWeight: '900'
  },
  outlineButton: {
    marginTop: 12,
    width: '100%',
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8
  },
  outlineText: {
    color: colors.text,
    fontWeight: '900'
  },
  primaryButton: {
    width: '100%',
    height: 52,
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
  },
  tabs: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingTop: 4
  },
  tabButton: {
    minHeight: 46,
    alignItems: 'center',
    gap: 9
  },
  tabText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '900'
  },
  tabTextActive: {
    color: colors.text
  },
  activeLine: {
    width: 34,
    height: 3,
    borderRadius: 999,
    backgroundColor: colors.amber
  },
  section: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 18
  },
  sectionTitleRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start'
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900'
  },
  sectionSubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 5
  },
  field: {
    gap: 5
  },
  fieldLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '900',
    textTransform: 'uppercase'
  },
  fieldValue: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900'
  },
  bioText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 22
  },
  rowCard: {
    minHeight: 62,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  rowBody: {
    flex: 1,
    minWidth: 0
  },
  rowTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900'
  },
  rowMeta: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 3
  },
  inlineInputRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center'
  },
  inlineInput: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    color: colors.text,
    paddingHorizontal: 14,
    fontSize: 14
  },
  multiline: {
    minHeight: 140,
    paddingTop: 12
  },
  smallButton: {
    minWidth: 76,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center'
  },
  smallButtonText: {
    color: colors.black,
    fontWeight: '900'
  },
  skillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10
  },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.amberSoft,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  skillChipText: {
    color: colors.amber,
    fontWeight: '900'
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5,7,10,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22
  },
  qrSheet: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 20,
    alignItems: 'center',
    gap: 14
  },
  closeButton: {
    position: 'absolute',
    right: 16,
    top: 16,
    zIndex: 2
  },
  modalTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900'
  },
  qrName: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900'
  },
  editSheet: {
    width: '100%',
    maxHeight: '90%',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 14
  },
  editFields: {
    gap: 14
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  }
});
