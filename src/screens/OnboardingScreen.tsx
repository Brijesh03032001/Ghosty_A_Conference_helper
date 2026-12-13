// First-run profile setup. The AI uses these answers to score contacts and to
// write follow-ups in the user's own voice, so the basics are asked up front.

import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BriefcaseBusiness, GraduationCap } from 'lucide-react-native';

import { ErrorText, LabeledInput, PrimaryButton, splitList } from '../components/ui';
import { useGhostyStore } from '../store/useGhostyStore';
import { colors } from '../theme/colors';
import { AccountRole } from '../types';

export function OnboardingScreen() {
  const profile = useGhostyStore((state) => state.profile);
  const saveProfile = useGhostyStore((state) => state.saveProfile);

  const [accountRole, setAccountRole] = useState<AccountRole>(profile?.accountRole ?? 'student');
  const [name, setName] = useState(profile?.name ?? '');
  const [title, setTitle] = useState(profile?.title ?? '');
  const [school, setSchool] = useState(profile?.school ?? '');
  const [careerGoal, setCareerGoal] = useState(profile?.careerGoal ?? '');
  const [targetRoles, setTargetRoles] = useState((profile?.targetRoles ?? []).join(', '));
  const [skills, setSkills] = useState((profile?.skills ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    if (!name.trim()) {
      setError('Add your name so follow-ups can be signed.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveProfile({
        accountRole,
        name: name.trim(),
        title: title.trim(),
        school: school.trim(),
        careerGoal: careerGoal.trim(),
        targetRoles: splitList(targetRoles),
        skills: splitList(skills),
        onboardedAt: new Date().toISOString()
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your profile.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Set up your profile</Text>
        <Text style={styles.subtitle}>
          Ghosty uses this to rank who matters for your goals and to write follow-ups that sound like you.
          You can change it any time.
        </Text>

        <View style={styles.roleRow}>
          <RoleButton active={accountRole === 'student'} label="Student" role="student" onPress={setAccountRole} />
          <RoleButton active={accountRole === 'recruiter'} label="Recruiter" role="recruiter" onPress={setAccountRole} />
        </View>

        <LabeledInput label="Your name" value={name} onChangeText={setName} autoComplete="name" placeholder="Full name" />
        <LabeledInput label="Title" value={title} onChangeText={setTitle} placeholder="e.g. MS Computer Science student" />
        <LabeledInput label="School or company" value={school} onChangeText={setSchool} placeholder="e.g. Arizona State University" />
        <LabeledInput
          label="Career goal"
          value={careerGoal}
          onChangeText={setCareerGoal}
          placeholder="e.g. Land a backend engineering internship for summer"
          multiline
        />
        <LabeledInput
          label="Target roles"
          value={targetRoles}
          onChangeText={setTargetRoles}
          placeholder="Software Engineer, ML Engineer"
          hint="Separate with commas."
        />
        <LabeledInput
          label="Top skills"
          value={skills}
          onChangeText={setSkills}
          placeholder="Python, TypeScript, PostgreSQL"
          hint="Separate with commas. Used by “Add skill highlight”."
        />

        <ErrorText>{error}</ErrorText>
        <PrimaryButton label="Start using Ghosty" onPress={finish} loading={saving} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function RoleButton({
  active,
  label,
  role,
  onPress
}: {
  active: boolean;
  label: string;
  role: AccountRole;
  onPress: (role: AccountRole) => void;
}) {
  const Icon = role === 'student' ? GraduationCap : BriefcaseBusiness;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: active }}
      style={[styles.roleButton, active && styles.roleButtonActive]}
      onPress={() => onPress(role)}
    >
      <Icon size={22} color={active ? colors.black : colors.text} />
      <Text style={[styles.roleText, active && styles.roleTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background
  },
  screen: {
    flex: 1
  },
  content: {
    paddingHorizontal: 22,
    paddingTop: 72,
    paddingBottom: 48,
    gap: 16
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900'
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 22
  },
  roleRow: {
    flexDirection: 'row',
    gap: 12
  },
  roleButton: {
    flex: 1,
    height: 76,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.backgroundSoft
  },
  roleButtonActive: {
    backgroundColor: colors.amber,
    borderColor: colors.amber
  },
  roleText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900'
  },
  roleTextActive: {
    color: colors.black
  }
});
