import React, { useEffect, useRef, useState } from 'react'
import {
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
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import { auth } from '../lib/supabase'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')

function PasswordField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <View style={fieldStyles.wrap}>
      <Text style={fieldStyles.label}>{label}</Text>
      <View style={fieldStyles.inputRow}>
        <TextInput
          style={fieldStyles.input}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={Colors.textMuted}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TouchableOpacity
          onPress={() => setVisible((v) => !v)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={fieldStyles.eyeBtn}
        >
          <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={19} color={Colors.textMuted} />
        </TouchableOpacity>
      </View>
    </View>
  )
}

const fieldStyles = StyleSheet.create({
  wrap: { marginBottom: Spacing.lg },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.lg,
    height: 52,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.textPrimary,
    paddingRight: 8,
  },
  eyeBtn: { padding: 4 },
})

export default function ChangePasswordScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'ChangePassword'>>()
  const { user } = useAuth()
  const { t } = useI18n()
  const insets = useSafeAreaInsets()

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-18)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const validate = () => {
    if (!currentPassword) return 'Enter your current password.'
    if (newPassword.length < 8)             return 'New password must be at least 8 characters.'
    if (newPassword.length > 72)            return 'New password must be 72 characters or fewer.'
    if (newPassword === currentPassword)    return 'New password must differ from your current password.'
    if (newPassword !== confirmPassword)    return 'Passwords do not match.'
    return null
  }

  const handleSubmit = async () => {
    const err = validate()
    if (err) { Alert.alert('Invalid input', err); return }
    if (!user?.email) { Alert.alert('Error', 'No account found. Please sign in again.'); return }

    setLoading(true)
    try {
      // Re-authenticate with current password to verify identity
      const { session, error: authError } = await auth.signIn(user.email, currentPassword)
      if (authError || !session) {
        Alert.alert('Incorrect password', 'Your current password is wrong. Please try again.')
        return
      }

      const { ok, error: changeError } = await auth.changePassword(newPassword, session.access_token)
      if (!ok) {
        Alert.alert('Update failed', changeError || 'Could not update password. Try again.')
        return
      }

      Alert.alert('Password updated', 'Your password has been changed successfully.', [
        { text: 'Done', onPress: () => navigation.goBack() },
      ])
    } catch {
      Alert.alert('Error', 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.root}>
        {/* ── Dark header ── */}
        <Animated.View
          style={[
            styles.header,
            { paddingTop: insets.top + 16 },
            { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
          ]}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={SW} height={140}>
              <Circle cx={SW + 10} cy={-10} r={160} fill="rgba(255,255,255,0.034)" />
              <Circle cx={-16} cy={140} r={120} fill="rgba(255,255,255,0.025)" />
              <Circle cx={SW * 0.6} cy={60} r={200} fill="rgba(59,130,246,0.065)" />
            </Svg>
          </View>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="chevron-back" size={22} color="rgba(255,255,255,0.8)" />
          </TouchableOpacity>
          <Text style={styles.eyebrow}>SECURITY</Text>
          <Text style={styles.title}>{t('changePassword')}</Text>
        </Animated.View>

        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.infoCard}>
            <Ionicons name="shield-checkmark-outline" size={18} color={Colors.blue} />
            <Text style={styles.infoText}>{t('securityVerifyMsg')}</Text>
          </View>

          <View style={styles.formCard}>
            <PasswordField
              label={t('currentPasswordLabel')}
              value={currentPassword}
              onChange={setCurrentPassword}
              placeholder={t('enterCurrentPw')}
            />
            <View style={styles.divider} />
            <PasswordField
              label={t('newPasswordLabel')}
              value={newPassword}
              onChange={setNewPassword}
              placeholder={t('minChars')}
            />
            <PasswordField
              label={t('confirmPasswordLabel')}
              value={confirmPassword}
              onChange={setConfirmPassword}
              placeholder={t('repeatNewPw')}
            />

            {/* Strength hint */}
            {newPassword.length > 0 && (
              <View style={styles.strengthRow}>
                {[8, 12, 16].map((threshold) => (
                  <View
                    key={threshold}
                    style={[
                      styles.strengthBar,
                      newPassword.length >= threshold && styles.strengthBarFilled,
                    ]}
                  />
                ))}
                <Text style={styles.strengthLabel}>
                  {newPassword.length < 8 ? t('strengthTooShort') : newPassword.length < 12 ? t('strengthGood') : t('strengthStrong')}
                </Text>
              </View>
            )}
          </View>

          <TouchableOpacity
            style={[styles.submitBtn, loading && { opacity: 0.65 }]}
            onPress={handleSubmit}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <Text style={styles.submitBtnText}>{t('updating')}</Text>
            ) : (
              <>
                <Ionicons name="lock-closed-outline" size={18} color={Colors.white} />
                <Text style={styles.submitBtnText}>{t('updatePassword')}</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: Spacing.xl,
    paddingBottom: 22,
    overflow: 'hidden',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.8,
    color: 'rgba(255,255,255,0.32)',
    marginBottom: 3,
  },
  title: { fontSize: 28, fontWeight: '800', color: Colors.white, letterSpacing: -0.5 },

  content: { padding: Spacing.xl, paddingTop: Spacing.xxl },

  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Colors.blueSoft,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.xxl,
    borderWidth: 1,
    borderColor: Colors.blue + '22',
  },
  infoText: { flex: 1, fontSize: 13, color: Colors.blue, lineHeight: 18 },

  formCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    marginBottom: Spacing.xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
    marginBottom: Spacing.lg,
  },

  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  strengthBar: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.surface2,
  },
  strengthBarFilled: { backgroundColor: Colors.blue },
  strengthLabel: { fontSize: 11, color: Colors.textMuted, fontWeight: '600', minWidth: 48 },

  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 17,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  submitBtnText: { fontSize: 16, fontWeight: '700', color: Colors.white },
})
