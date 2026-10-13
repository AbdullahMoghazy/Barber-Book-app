import React, { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Circle } from 'react-native-svg'
import * as WebBrowser from 'expo-web-browser'
import * as Google from 'expo-auth-session/providers/google'
import * as AppleAuthentication from 'expo-apple-authentication'
import * as Crypto from 'expo-crypto'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import { Colors, Radius, Spacing } from '../theme'
import { GOOGLE_IOS_CLIENT_ID, GOOGLE_ANDROID_CLIENT_ID, GOOGLE_WEB_CLIENT_ID } from '../config/env'

WebBrowser.maybeCompleteAuthSession()

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')
// AsyncStorage keys for persisting brute-force state across app restarts.
const LOGIN_COOLDOWN_KEY  = '@shortcut/login_cooldown_until'
const LOGIN_ATTEMPTS_KEY  = '@shortcut/login_failed_attempts'
// Exponential lockout schedule: 30s → 2m → 5m → 15m → 30m
const LOCKOUT_SCHEDULE_SECS = [30, 120, 300, 900, 1800]

type Mode = 'signin' | 'signup'
type AuthSubmitResult = { ok: boolean; error?: string; needsEmailConfirmation?: boolean }

const signUpRateLimitMessage =
  'Too many confirmation emails were requested. Wait about a minute, then try again. If an email already arrived, open it to confirm your account.'

function formatAuthAlertMessage(mode: Mode, error?: string) {
  if (mode === 'signup' && error?.toLowerCase().includes('rate limit')) return signUpRateLimitMessage
  return error
}

// ─── Field component (defined outside to avoid keyboard dismiss) ──────────────
interface FieldProps {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder: string
  keyboardType?: any
  secureEntry?: boolean
  error?: string
  rightIcon?: React.ReactNode
}

const Field = memo(({ label, value, onChange, placeholder, keyboardType, secureEntry, error, rightIcon }: FieldProps) => (
  <View style={fieldStyles.wrap}>
    <Text style={fieldStyles.label}>{label}</Text>
    <View style={[fieldStyles.inputRow, error ? fieldStyles.inputError : null]}>
      <TextInput
        style={fieldStyles.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        keyboardType={keyboardType}
        secureTextEntry={secureEntry}
        autoCorrect={false}
        spellCheck={false}
      />
      {rightIcon}
    </View>
    {error ? <Text style={fieldStyles.error}>{error}</Text> : null}
  </View>
))

const fieldStyles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
  },
  inputError: { borderColor: Colors.error },
  input: { flex: 1, fontSize: 15, color: Colors.textPrimary, paddingVertical: 13 },
  error: { fontSize: 12, color: Colors.error },
})
// ─────────────────────────────────────────────────────────────────────────────

export default function LoginScreen({ navigation }: { navigation: NativeStackNavigationProp<RootStackParamList, 'Login'> }) {
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const { signIn, signUp, signInWithOAuthToken, resetPassword, resendConfirmation } = useAuth()
  const hasGoogleClientId = Boolean(Platform.select({
    ios: GOOGLE_IOS_CLIENT_ID,
    android: GOOGLE_ANDROID_CLIENT_ID,
    web: GOOGLE_WEB_CLIENT_ID,
  }))

  const [_googleRequest, googleResponse, promptGoogleAsync] = Google.useAuthRequest({
    iosClientId: GOOGLE_IOS_CLIENT_ID || 'unconfigured',
    androidClientId: GOOGLE_ANDROID_CLIENT_ID || 'unconfigured',
    webClientId: GOOGLE_WEB_CLIENT_ID || 'unconfigured',
  })
  const [appleAvailable, setAppleAvailable] = useState(false)

  useEffect(() => {
    if (Platform.OS === 'ios') {
      AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (googleResponse?.type === 'success') {
      const idToken = googleResponse.params?.id_token
      if (!idToken) { Alert.alert('Sign In Failed', 'No token returned from Google.'); return }
      setLoading(true)
      signInWithOAuthToken('google', idToken)
        .then(r => { if (!r.ok) Alert.alert('Sign In Failed', r.error || 'Google sign in failed.') })
        .finally(() => setLoading(false))
    } else if (googleResponse?.type === 'error') {
      Alert.alert('Sign In Failed', googleResponse.error?.message || 'Google sign in failed.')
    }
  }, [googleResponse])

  const handleAppleSignIn = useCallback(async () => {
    try {
      const rawNonce = Crypto.randomUUID()
      const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce)
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      })
      if (!credential.identityToken) { Alert.alert('Sign In Failed', 'No token returned from Apple.'); return }
      const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ') || undefined
      setLoading(true)
      const result = await signInWithOAuthToken('apple', credential.identityToken, name, rawNonce)
      if (!result.ok) Alert.alert('Sign In Failed', result.error || 'Apple sign in failed.')
    } catch (err: any) {
      if (err?.code !== 'ERR_CANCELED') Alert.alert('Sign In Failed', err?.message || 'Apple sign in failed.')
    } finally {
      setLoading(false)
    }
  }, [signInWithOAuthToken])

  const [mode, setMode] = useState<Mode>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [showResend, setShowResend] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)
  // Client-side brute-force guard: exponential lockout after 5 failed sign-in attempts.
  // Both the attempt count and lockout tier are persisted so they survive an app kill/restart.
  const failedAttempts = useRef(0)
  const lockoutCount   = useRef(0)
  const cooldownUntil  = useRef<number>(0)
  const [cooldownSecs, setCooldownSecs] = useState(0)

  // Restore cooldown timestamp and prior attempt/lockout counts from a previous session.
  useEffect(() => {
    AsyncStorage.getItem(LOGIN_COOLDOWN_KEY).then(val => {
      if (!val) return
      const until = Number(val)
      if (until > Date.now()) {
        cooldownUntil.current = until
        setCooldownSecs(Math.ceil((until - Date.now()) / 1000))
      } else {
        AsyncStorage.removeItem(LOGIN_COOLDOWN_KEY).catch(() => {})
      }
    }).catch(() => {})

    AsyncStorage.getItem(LOGIN_ATTEMPTS_KEY).then(val => {
      if (!val) return
      const parsed = JSON.parse(val)
      failedAttempts.current = parsed.attempts    ?? 0
      lockoutCount.current   = parsed.lockoutCount ?? 0
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (cooldownSecs <= 0) return
    const t = setTimeout(() => setCooldownSecs((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(t)
  }, [cooldownSecs])

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-24)).current
  const formFade  = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
      Animated.timing(formFade, { toValue: 1, duration: 600, delay: 200, useNativeDriver: true }),
    ]).start()
  }, [])

  const clearError = (key: string) => {
    if (errors[key]) setErrors((prev) => { const next = { ...prev }; delete next[key]; return next })
  }

  const validate = () => {
    const e: Record<string, string> = {}
    if (mode === 'signup' && !name.trim()) e.name = t('name') + ' ' + t('error').toLowerCase()
    if (!email.trim()) e.email = t('email') + ' ' + t('error').toLowerCase()
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = t('email')
    if (!password) e.password = t('password') + ' ' + t('error').toLowerCase()
    else if (mode === 'signup' && password.length < 8) e.password = t('atLeast8Chars')
    if (mode === 'signup' && !termsAccepted) e.terms = t('youMustAcceptTerms')
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async () => {
    if (!validate()) return
    // Enforce client-side cooldown after repeated failures
    if (Date.now() < cooldownUntil.current) {
      Alert.alert(t('error'), t('tryAgainIn', { secs: String(cooldownSecs) }))
      return
    }
    setLoading(true)
    try {
      const result: AuthSubmitResult = mode === 'signin'
        ? await signIn(email, password)
        : await signUp(email, password, name)
      if (mode === 'signup' && result.ok && result.needsEmailConfirmation) {
        setShowResend(true)
        Alert.alert(
          'Check Your Email',
          'We sent a confirmation link to your email. Open it, then sign in.',
          [{ text: 'OK', onPress: () => switchMode('signin') }],
        )
      } else if (!result.ok) {
        // Track failures only for sign-in (not sign-up)
        if (mode === 'signin') {
          failedAttempts.current += 1
          AsyncStorage.setItem(LOGIN_ATTEMPTS_KEY, JSON.stringify({
            attempts: failedAttempts.current, lockoutCount: lockoutCount.current,
          })).catch(() => {})
          if (failedAttempts.current >= 5) {
            const lockSecs = LOCKOUT_SCHEDULE_SECS[
              Math.min(lockoutCount.current, LOCKOUT_SCHEDULE_SECS.length - 1)
            ]
            lockoutCount.current  += 1
            failedAttempts.current = 0
            cooldownUntil.current  = Date.now() + lockSecs * 1000
            // Persist both keys so the lock survives an app kill/restart.
            AsyncStorage.setItem(LOGIN_COOLDOWN_KEY, String(cooldownUntil.current)).catch(() => {})
            AsyncStorage.setItem(LOGIN_ATTEMPTS_KEY, JSON.stringify({
              attempts: failedAttempts.current, lockoutCount: lockoutCount.current,
            })).catch(() => {})
            setCooldownSecs(lockSecs)
          }
        }
        Alert.alert(
          mode === 'signin' ? 'Sign In Failed' : 'Sign Up Failed',
          formatAuthAlertMessage(mode, result.error) || 'Something went wrong. Please try again.',
        )
      } else {
        failedAttempts.current = 0
        lockoutCount.current   = 0
        AsyncStorage.removeItem(LOGIN_COOLDOWN_KEY).catch(() => {})
        AsyncStorage.removeItem(LOGIN_ATTEMPTS_KEY).catch(() => {})
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleForgotPassword = async () => {
    const trimmed = email.trim().toLowerCase()
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      Alert.alert('Enter your email', 'Type your email address in the field above, then tap Forgot Password.')
      return
    }
    const { ok, error } = await resetPassword(trimmed)
    if (ok) {
      Alert.alert('Password reset sent', `Check ${trimmed} for a reset link.`)
    } else {
      Alert.alert('Error', error || 'Could not send reset email. Try again.')
    }
  }

  const handleResendConfirmation = async () => {
    const trimmed = email.trim().toLowerCase()
    if (!trimmed) return
    setResendLoading(true)
    const { ok, error } = await resendConfirmation(trimmed)
    setResendLoading(false)
    if (ok) {
      Alert.alert('Email resent', `A new confirmation link was sent to ${trimmed}.`)
    } else {
      Alert.alert('Error', error || 'Could not resend email. Try again.')
    }
  }

  const switchMode = (m: Mode) => {
    setMode(m)
    setErrors({})
    setName('')
    setEmail('')
    setPassword('')
    setTermsAccepted(false)
    setShowResend(false)
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {/* ── Premium brand block ── */}
        <Animated.View
          style={[
            styles.brandBlock,
            { paddingTop: insets.top + 32 },
            { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
          ]}
        >
          {/* Decorative orbs */}
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={SW} height={260}>
              <Circle cx={SW + 10} cy={-10} r={180} fill="rgba(255,255,255,0.035)" />
              <Circle cx={-20} cy={260} r={150} fill="rgba(255,255,255,0.025)" />
              <Circle cx={SW * 0.5} cy={120} r={240} fill="rgba(59,130,246,0.07)" />
              <Circle cx={40} cy={40} r={50} fill="rgba(255,255,255,0.022)" />
            </Svg>
          </View>

          {/* Logo */}
          <View style={styles.logoMark}>
            <Ionicons name="cut" size={26} color={Colors.white} />
          </View>

          <Text style={styles.brandEyebrow}>SHORTCUT</Text>
          <Text style={styles.brandTitle}>
            {mode === 'signin' ? t('welcomeBack') : t('joinShortcut')}
          </Text>
          <Text style={styles.brandSub}>
            {mode === 'signin' ? t('signInToAccount') : t('createFreeAccount')}
          </Text>
        </Animated.View>

        {/* ── Form card ── */}
        <Animated.View style={[styles.formCard, { opacity: formFade }]}>
          {/* Mode toggle */}
          <View style={styles.modeToggle}>
            {(['signin', 'signup'] as Mode[]).map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.modeBtn, mode === m && styles.modeBtnActive]}
                onPress={() => switchMode(m)}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeBtnText, mode === m && styles.modeBtnTextActive]}>
                  {m === 'signin' ? t('signIn') : t('signUp')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Fields */}
          <View style={styles.form}>
            {mode === 'signup' && (
              <Field
                label={t('fullName')}
                value={name}
                onChange={(v) => { setName(v); clearError('name') }}
                placeholder={t('yourName')}
                error={errors.name}
              />
            )}
            <Field
              label={t('email')}
              value={email}
              onChange={(v) => { setEmail(v); clearError('email') }}
              placeholder="you@example.com"
              keyboardType="email-address"
              error={errors.email}
            />
            <Field
              label={t('password')}
              value={password}
              onChange={(v) => { setPassword(v); clearError('password') }}
              placeholder={mode === 'signup' ? t('atLeast8CharsNumber') : '••••••••'}
              secureEntry={!showPw}
              error={errors.password}
              rightIcon={
                <TouchableOpacity onPress={() => setShowPw((p) => !p)} style={{ padding: 4 }}>
                  <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={20} color={Colors.textMuted} />
                </TouchableOpacity>
              }
            />
          </View>

          {/* Forgot password — signin only */}
          {mode === 'signin' && (
            <TouchableOpacity onPress={handleForgotPassword} activeOpacity={0.7} style={styles.forgotRow}>
              <Text style={styles.forgotText}>{t('forgotPassword')}</Text>
            </TouchableOpacity>
          )}

          {/* Terms consent — signup only */}
          {mode === 'signup' && (
            <TouchableOpacity
              style={styles.termsRow}
              onPress={() => { setTermsAccepted(v => !v); setErrors(prev => { const n = { ...prev }; delete n.terms; return n }) }}
              activeOpacity={0.8}
            >
              <View style={[styles.checkbox, termsAccepted && styles.checkboxChecked]}>
                {termsAccepted && <Ionicons name="checkmark" size={12} color={Colors.white} />}
              </View>
              <Text style={styles.termsText}>
                {t('agreeToTerms')}{' '}
                <Text style={styles.termsLink} onPress={() => navigation.navigate('Terms')}>
                  {t('termsConditions')}
                </Text>
                {' '}{t('andConjunction')}{' '}
                <Text style={styles.termsLink} onPress={() => navigation.navigate('Terms')}>
                  {t('privacyPolicy')}
                </Text>
              </Text>
            </TouchableOpacity>
          )}
          {errors.terms ? <Text style={styles.termsError}>{errors.terms}</Text> : null}

          {/* Submit */}
          <TouchableOpacity
            style={[styles.submitBtn, (loading || cooldownSecs > 0) && styles.submitBtnDisabled]}
            onPress={handleSubmit}
            activeOpacity={0.88}
            disabled={loading || cooldownSecs > 0}
          >
            {loading
              ? <ActivityIndicator color={Colors.white} size="small" />
              : <Text style={styles.submitText}>
                  {cooldownSecs > 0
                    ? t('tryAgainIn', { secs: String(cooldownSecs) })
                    : mode === 'signin' ? t('signIn') : t('createAccount')}
                </Text>}
          </TouchableOpacity>

          {/* Resend confirmation — shown after signup needs email confirm */}
          {showResend && (
            <TouchableOpacity
              onPress={handleResendConfirmation}
              disabled={resendLoading}
              activeOpacity={0.75}
              style={styles.resendRow}
            >
              <Text style={styles.resendText}>
                {resendLoading ? t('sending') : t('resendConfirmation')}
              </Text>
            </TouchableOpacity>
          )}

          {/* Social sign-in */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>{t('orContinueWith')}</Text>
            <View style={styles.dividerLine} />
          </View>
          <View style={styles.socialRow}>
            {hasGoogleClientId && (
              <TouchableOpacity
                style={styles.socialBtn}
                onPress={() => promptGoogleAsync()}
                activeOpacity={0.8}
                disabled={loading}
              >
                <Svg width={18} height={18} viewBox="0 0 48 48">
                  <Circle cx="24" cy="24" r="24" fill="transparent" />
                </Svg>
                {/* Inline Google 'G' using text — no extra image asset needed */}
                <Text style={[styles.socialBtnText, { color: '#EA4335', fontWeight: '800', fontSize: 15 }]}>G</Text>
                <Text style={styles.socialBtnText}>Google</Text>
              </TouchableOpacity>
            )}
            {appleAvailable && (
              <TouchableOpacity
                style={styles.socialBtn}
                onPress={handleAppleSignIn}
                activeOpacity={0.8}
                disabled={loading}
              >
                <Ionicons name="logo-apple" size={18} color={Colors.textPrimary} />
                <Text style={styles.socialBtnText}>Apple</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Switch mode */}
          <View style={styles.switchRow}>
            <Text style={styles.switchText}>
              {mode === 'signin' ? t('noAccount') + ' ' : t('haveAccount') + ' '}
            </Text>
            <TouchableOpacity onPress={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}>
              <Text style={styles.switchLink}>{mode === 'signin' ? t('signUp') : t('signIn')}</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Brand block ───────────────────────────────────────────────
  brandBlock: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: 28,
    paddingBottom: 36,
    alignItems: 'center',
    overflow: 'hidden',
  },
  logoMark: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  brandEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 3,
    color: 'rgba(255,255,255,0.35)',
    marginBottom: 6,
  },
  brandTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  brandSub: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.55)',
    fontWeight: '500',
  },

  // ── Form card ─────────────────────────────────────────────────
  formCard: {
    backgroundColor: Colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -20,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 8,
  },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: Colors.surface1,
    borderRadius: Radius.full,
    padding: 3,
    marginBottom: 28,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modeBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: Radius.full },
  modeBtnActive: {
    backgroundColor: Colors.white,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  modeBtnText: { fontSize: 14, fontWeight: '600', color: Colors.textMuted },
  modeBtnTextActive: { color: Colors.textPrimary },
  form: { gap: 18, marginBottom: 20 },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 8 },
  checkbox: {
    width: 20, height: 20, borderRadius: 5,
    borderWidth: 1.5, borderColor: Colors.border,
    backgroundColor: Colors.surface1,
    alignItems: 'center', justifyContent: 'center',
    marginTop: 1,
  },
  checkboxChecked: { backgroundColor: Colors.blue, borderColor: Colors.blue },
  termsText: { flex: 1, fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },
  termsLink: { color: Colors.blue, fontWeight: '600' },
  termsError: { fontSize: 12, color: Colors.error, marginBottom: 10, marginTop: -4 },
  submitBtn: {
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 20,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitText: { fontSize: 16, fontWeight: '700', color: Colors.white },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  switchText: { fontSize: 14, color: Colors.textMuted },
  switchLink: { fontSize: 14, fontWeight: '700', color: Colors.blue },
  forgotRow: { alignSelf: 'flex-end', marginTop: -10, marginBottom: 4 },
  forgotText: { fontSize: 13, color: Colors.blue, fontWeight: '600' },
  resendRow: { alignItems: 'center', paddingVertical: 8, marginBottom: 8 },
  resendText: { fontSize: 13, color: Colors.textMuted, textDecorationLine: 'underline' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerText: { fontSize: 12, color: Colors.textMuted, fontWeight: '500' },
  socialRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  socialBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.lg,
    paddingVertical: 13, backgroundColor: Colors.surface0,
  },
  socialBtnText: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
})
