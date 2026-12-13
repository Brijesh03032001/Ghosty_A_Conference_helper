// Email + password sign-in (Supabase Auth). "Confirm email" is turned off in
// the Supabase project, so creating an account signs you straight in and no
// email has to be sent.

import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Eye, EyeOff, Lock, Mail, MapPin } from 'lucide-react-native';

import { ErrorText, PrimaryButton } from '../components/ui';
import { supabase } from '../lib/supabase';
import { colors } from '../theme/colors';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

type Mode = 'signIn' | 'signUp';

export function SignInScreen() {
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async () => {
    const address = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(address)) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`Use a password of at least ${MIN_PASSWORD} characters.`);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    if (mode === 'signIn') {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: address, password });
      setBusy(false);
      if (signInError) {
        setError(
          /invalid login credentials/i.test(signInError.message)
            ? 'Wrong email or password. New here? Create an account below.'
            : signInError.message
        );
      }
      // On success, App.tsx sees the new session and moves on.
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({ email: address, password });
    setBusy(false);
    if (signUpError) {
      setError(signUpError.message);
      return;
    }
    if (!data.session) {
      // The project still requires email confirmation.
      setNotice(
        'Account created, but this Supabase project still asks for email confirmation. Turn off “Confirm email” in Supabase (Authentication → Sign In / Providers → Email), or open the link we emailed you, then sign in.'
      );
      setMode('signIn');
    }
  };

  const switchMode = () => {
    setMode((current) => (current === 'signIn' ? 'signUp' : 'signIn'));
    setError(null);
    setNotice(null);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.logoBlock}>
        <View style={styles.logo}>
          <MapPin size={30} color={colors.black} />
        </View>
        <Text style={styles.brand}>Ghosty</Text>
      </View>

      <View style={styles.heroCopy}>
        <Text style={styles.title}>{mode === 'signIn' ? 'Sign in to Ghosty' : 'Create your account'}</Text>
        <Text style={styles.subtitle}>Never let a great conversation ghost you.</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.inputWrap}>
          <Mail size={19} color={colors.textMuted} />
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            style={styles.input}
          />
        </View>

        <View style={styles.inputWrap}>
          <Lock size={19} color={colors.textMuted} />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder={mode === 'signUp' ? `Password (${MIN_PASSWORD}+ characters)` : 'Password'}
            placeholderTextColor={colors.textMuted}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
            textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
            returnKeyType="go"
            onSubmitEditing={submit}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            onPress={() => setShowPassword((value) => !value)}
            hitSlop={10}
          >
            {showPassword ? <EyeOff size={19} color={colors.textMuted} /> : <Eye size={19} color={colors.textMuted} />}
          </Pressable>
        </View>

        <ErrorText>{error}</ErrorText>
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <PrimaryButton label={mode === 'signIn' ? 'Sign in' : 'Create account'} onPress={submit} loading={busy} />

        <Pressable onPress={switchMode} disabled={busy} style={styles.switchRow}>
          <Text style={styles.switchText}>
            {mode === 'signIn' ? 'New to Ghosty? ' : 'Already have an account? '}
            <Text style={styles.link}>{mode === 'signIn' ? 'Create an account' : 'Sign in'}</Text>
          </Text>
        </Pressable>
      </View>

      <Text style={styles.footerText}>Your contacts and notes are private to your account.</Text>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 24,
    paddingTop: 82,
    paddingBottom: 34,
    justifyContent: 'space-between'
  },
  logoBlock: {
    alignItems: 'center',
    gap: 14
  },
  logo: {
    width: 62,
    height: 62,
    borderRadius: 18,
    backgroundColor: colors.amber,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.amber,
    shadowOpacity: 0.3,
    shadowRadius: 20
  },
  brand: {
    color: colors.text,
    fontSize: 34,
    fontWeight: '900'
  },
  heroCopy: {
    alignItems: 'center',
    gap: 12,
    marginTop: 18
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900'
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 15,
    textAlign: 'center'
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 16,
    shadowColor: colors.black,
    shadowOpacity: 0.28,
    shadowRadius: 24
  },
  inputWrap: {
    height: 58,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.backgroundSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 15
  },
  notice: {
    color: colors.amber,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700'
  },
  switchRow: {
    alignItems: 'center'
  },
  switchText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700'
  },
  link: {
    color: colors.amber,
    fontWeight: '900'
  },
  footerText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center'
  }
});
