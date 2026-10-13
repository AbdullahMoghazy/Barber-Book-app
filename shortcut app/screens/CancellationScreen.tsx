import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useBooking } from '../context/BookingContext'
import { useI18n } from '../context/I18nContext'
import { auth, rpc, supabaseUrl as SUPABASE_URL } from '../lib/supabase'
import { calculateCancellationPolicy } from '../logic/cancellationRules'
import { dateKeyToday, dateKeyTomorrow, labelForDateKey } from '../data/dateUtils'
import { canSelfCancelBooking } from '../lib/bookingState'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')

// ─── Warning Modal ────────────────────────────────────────────────────────────

function CancellationWarningModal({
  visible,
  onKeep,
  onConfirmCancel,
  labels,
}: {
  visible: boolean
  onKeep: () => void
  onConfirmCancel: () => void
  labels: { heading: string; keep: string; cancel: string; bodyLine1: string; bodyLine2: string }
}) {
  const scaleAnim = useRef(new Animated.Value(0.88)).current
  const fadeAnim  = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(scaleAnim, { toValue: 1, friction: 9, tension: 80, useNativeDriver: true }),
      ]).start()
    } else {
      scaleAnim.setValue(0.88)
      fadeAnim.setValue(0)
    }
  }, [visible])

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onKeep}>
      <Animated.View style={[modalStyles.backdrop, { opacity: fadeAnim }]}>
        <Animated.View style={[modalStyles.sheet, { transform: [{ scale: scaleAnim }] }]}>
          <View style={modalStyles.iconWrap}>
            <Ionicons name="warning" size={28} color={Colors.warning} />
          </View>
          <Text style={modalStyles.heading}>{labels.heading}</Text>
          <Text style={modalStyles.body}>
            {labels.bodyLine1}
            {'\n\n'}
            {labels.bodyLine2}
          </Text>
          <View style={modalStyles.divider} />
          <TouchableOpacity style={modalStyles.keepBtn} onPress={onKeep} activeOpacity={0.88}>
            <Ionicons name="checkmark-circle-outline" size={18} color={Colors.blue} />
            <Text style={modalStyles.keepBtnText}>{labels.keep}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={modalStyles.cancelBtn} onPress={onConfirmCancel} activeOpacity={0.88}>
            <Text style={modalStyles.cancelBtnText}>{labels.cancel}</Text>
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    </Modal>
  )
}

const modalStyles = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
  },
  sheet: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xxl, padding: Spacing.xxl,
    width: '100%', alignItems: 'center', borderWidth: 1, borderColor: Colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 20 }, shadowOpacity: 0.3, shadowRadius: 40, elevation: 25,
  },
  iconWrap: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: Colors.warningBg,
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.lg,
    borderWidth: 1, borderColor: Colors.warning + '30',
  },
  heading: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.3, marginBottom: Spacing.md, textAlign: 'center' },
  body: { fontSize: 14, color: Colors.textSecondary, lineHeight: 21, textAlign: 'center', marginBottom: Spacing.xl },
  divider: { height: 1, backgroundColor: Colors.border, width: '100%', marginBottom: Spacing.xl },
  keepBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
    width: '100%', paddingVertical: 15, borderRadius: Radius.lg,
    backgroundColor: Colors.blueSoft, borderWidth: 1, borderColor: Colors.blue + '33', marginBottom: Spacing.sm,
  },
  keepBtnText: { fontSize: 15, fontWeight: '700', color: Colors.blue },
  cancelBtn: {
    width: '100%', paddingVertical: 15, borderRadius: Radius.lg,
    backgroundColor: Colors.warningBg, borderWidth: 1, borderColor: Colors.warning + '33', alignItems: 'center',
  },
  cancelBtnText: { fontSize: 15, fontWeight: '700', color: Colors.warning },
})

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function CancellationScreen({ route }: any) {
  const { bookingId } = route.params ?? {}
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Cancellation'>>()
  const { bookings, cancelBooking, markBookingCancelled, refreshBookings } = useBooking()
  const insets = useSafeAreaInsets()
  const { t } = useI18n()

  const [loading, setLoading] = useState(false)
  const [showWarning, setShowWarning] = useState(false)
  const [cancelledCode, setCancelledCode] = useState<string | null | undefined>(undefined)
  const [copied, setCopied] = useState(false)

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-18)).current

  useEffect(() => {
    if (!bookingId) navigation.goBack()
  }, [])

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const reservation = useMemo(
    () => bookings.find((b) => b.id === bookingId),
    [bookings, bookingId],
  )

  if (!bookingId) return null

  if (!reservation) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Text style={{ color: Colors.textSecondary, textAlign: 'center', padding: 24 }}>{t('reservationNotFound')}</Text>
      </View>
    )
  }

  const reservationDateISO = new Date(`${reservation.dateKey}T${reservation.time}`).toISOString()
  const policy = calculateCancellationPolicy(reservationDateISO)
  const todayKey    = dateKeyToday()
  const tomorrowKey = dateKeyTomorrow()
  const when = labelForDateKey(reservation.dateKey, todayKey, tomorrowKey)

  const handleCancel = () => {
    if (!canSelfCancelBooking(reservation)) {
      Alert.alert(t('supportRequired'), t('paidCancelMsg'))
      return
    }
    if (policy.refundType === 'none') {
      setShowWarning(true)
    } else {
      confirmCancellation()
    }
  }

  const confirmCancellation = async () => {
    setShowWarning(false)
    setLoading(true)
    try {
      if (reservation.id.startsWith('local-')) {
        await cancelBooking(reservation.id)
        setCancelledCode(null)
        return
      }

      const session = await auth.getSession()
      if (!session) throw new Error('Session expired. Please sign in again.')

      const res = await fetch(`${SUPABASE_URL}/functions/v1/cancel-booking`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ bookingId: reservation.id }),
      })
      const json = await res.json().catch(() => ({} as {
        ok?: boolean
        code?: string
        error?: string
        creditCode?: string | null
      }))

      if (res.status === 404 || json.code === 'NOT_FOUND') {
        let legacyCode: string | null = null
        if (policy.refundType === 'promo_credit') {
          const { data } = await rpc<{ ok: boolean; code?: string; error?: string }>(
            'create_cancellation_credit',
            {
              p_user_id: session.user.id,
              p_booking_id: reservation.id,
            },
          )
          if (!data?.ok) throw new Error(data?.error || 'Could not generate your credit code. Please try again.')
          legacyCode = data.code ?? null
        }
        await cancelBooking(reservation.id)
        setCancelledCode(legacyCode)
        return
      }

      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Cancellation failed. Please try again.')
      }

      markBookingCancelled(reservation.id)
      void refreshBookings()
      setCancelledCode(json.creditCode ?? null)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cancellation failed. Please try again.'
      Alert.alert('Error', message)
      return
    } finally {
      setLoading(false)
    }
  }

  const handleCopyCode = async () => {
    if (!cancelledCode) return
    await Clipboard.setStringAsync(cancelledCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // ── Post-cancellation success state ────────────────────────────────────────
  if (cancelledCode !== undefined) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: 16 }]}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={SW} height={140}>
              <Circle cx={SW + 10} cy={-10} r={160} fill="rgba(255,255,255,0.034)" />
              <Circle cx={-16} cy={140} r={120} fill="rgba(255,255,255,0.025)" />
              <Circle cx={SW * 0.6} cy={60} r={200} fill="rgba(59,130,246,0.065)" />
            </Svg>
          </View>
          <Text style={styles.eyebrow}>SHORTCUT</Text>
          <Text style={styles.title}>{t('cancelledHeader')}</Text>
        </View>

        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40, alignItems: 'center' }]}>
          {/* Success icon */}
          <View style={styles.successIconWrap}>
            <Ionicons name="checkmark-circle" size={52} color={Colors.success} />
          </View>
          <Text style={styles.successTitle}>{t('reservationCancelled')}</Text>
          <Text style={styles.successSub}>
            {cancelledCode ? t('cancellationWithCode') : t('cancellationNoCredit')}
          </Text>

          {/* Credit code box — only shown after cancellation */}
          {cancelledCode ? (
            <View style={styles.codeCard}>
              <View style={styles.codeCardHeader}>
                <Ionicons name="gift" size={18} color={Colors.blue} />
                <Text style={styles.codeCardLabel}>{t('yourCreditCode')}</Text>
              </View>
              <View style={styles.codeRow}>
                <Text style={styles.codeText}>{cancelledCode}</Text>
                <TouchableOpacity onPress={handleCopyCode} style={styles.copyBtn} activeOpacity={0.7}>
                  <Ionicons
                    name={copied ? 'checkmark-circle' : 'copy-outline'}
                    size={20}
                    color={copied ? Colors.success : Colors.blue}
                  />
                  <Text style={[styles.copyBtnText, copied && { color: Colors.success }]}>
                    {copied ? t('copied') : t('copy')}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.codeMeta}>{t('validForYear')}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={styles.homeBtn}
            activeOpacity={0.88}
            onPress={() => navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'Home' } }] })}
          >
            <Ionicons name="home-outline" size={18} color={Colors.white} />
            <Text style={styles.homeBtnText}>{t('goHome')}</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    )
  }

  // ── Pre-cancellation view ──────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      <CancellationWarningModal
        visible={showWarning}
        onKeep={() => setShowWarning(false)}
        onConfirmCancel={confirmCancellation}
        labels={{ heading: t('cancelReservationTitle'), keep: t('keepReservation'), cancel: t('yesCancelAnyway'), bodyLine1: t('cancelModalBodyLine1'), bodyLine2: t('cancelModalBodyLine2') }}
      />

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
        <Text style={styles.eyebrow}>SHORTCUT</Text>
        <Text style={styles.title}>{t('reservationHeader')}</Text>
      </Animated.View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Reservation Details */}
        <View style={styles.card}>
          <View style={styles.statusRow}>
            <Text style={styles.label}>{t('statusLabel')}</Text>
            <View style={styles.statusBadge}>
              <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
              <Text style={styles.statusText}>{t('confirmedStatus')}</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <Text style={styles.label}>{t('service')}</Text>
            <Text style={styles.value}>{reservation.serviceLabel}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>{t('providerLabel')}</Text>
            <Text style={styles.value}>{reservation.barberName || '—'}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>{t('locationLabel')}</Text>
            <Text style={styles.value}>{reservation.shopName}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.row}>
            <Text style={styles.label}>{t('dateAndTime')}</Text>
            <View style={styles.timeCol}>
              <Text style={styles.value}>{when}</Text>
              <Text style={styles.value}>{reservation.time}</Text>
            </View>
          </View>
        </View>

        {/* Cancellation Policy */}
        <View style={styles.policySection}>
          <Text style={styles.sectionLabel}>{t('cancellationPolicyTitle')}</Text>

          {policy.refundType === 'none' && (
            <View style={styles.urgencyCard}>
              <Ionicons name="warning" size={18} color={Colors.warning} />
              <Text style={styles.urgencyText}>
                {policy.warningMessage}
              </Text>
            </View>
          )}

          <View style={styles.policyBox}>
            <View style={styles.policyIconWrap}>
              <Ionicons
                name={policy.refundType === 'none' ? 'alert-circle' : 'information-circle'}
                size={20}
                color={policy.refundType === 'none' ? Colors.warning : Colors.blue}
              />
            </View>
            <Text style={styles.policyMessage}>{policy.message}</Text>
          </View>

          {policy.refundType === 'promo_credit' && (
            <View style={[styles.policyBox, styles.creditHintBox]}>
              <Ionicons name="gift-outline" size={20} color={Colors.blue} />
              <Text style={styles.policyMessage}>{t('promoCodeHint')}</Text>
            </View>
          )}
        </View>

        {/* Cancel Button */}
        <TouchableOpacity
          style={[styles.cancelButton, loading && styles.cancelButtonLoading]}
          onPress={handleCancel}
          activeOpacity={0.85}
          disabled={loading}
        >
          <Ionicons name="trash-outline" size={18} color={Colors.white} />
          <Text style={styles.cancelButtonText}>{loading ? t('cancellingBtn') : t('cancelReservationBtn')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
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
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center', marginBottom: 10,
  },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 2.8, color: 'rgba(255,255,255,0.32)', marginBottom: 3 },
  title: { fontSize: 28, fontWeight: '800', color: Colors.white, letterSpacing: -0.5 },

  content: { padding: Spacing.xl, paddingTop: Spacing.xxl },

  card: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xl, padding: Spacing.lg,
    borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.xl,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.md },
  label: { fontSize: 13, color: Colors.textMuted, fontWeight: '600' },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: Colors.successBg, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.full,
  },
  statusText: { fontSize: 12, fontWeight: '700', color: Colors.success },
  divider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.md },
  value: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary, textAlign: 'right', flex: 1, marginLeft: Spacing.md },
  timeCol: { alignItems: 'flex-end' },

  policySection: { marginBottom: Spacing.xl },
  sectionLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: Spacing.md },
  urgencyCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm,
    backgroundColor: Colors.warningBg, borderRadius: Radius.lg, padding: Spacing.md,
    marginBottom: Spacing.md, borderWidth: 1, borderColor: Colors.warning + '30',
  },
  urgencyText: { flex: 1, fontSize: 13, color: Colors.warning, lineHeight: 18, fontWeight: '500' },
  policyBox: {
    flexDirection: 'row', alignItems: 'flex-start',
    backgroundColor: Colors.blueSoft, borderRadius: Radius.lg, padding: Spacing.md,
    marginBottom: Spacing.md, gap: Spacing.md,
  },
  policyIconWrap: { marginTop: 2 },
  policyMessage: { flex: 1, fontSize: 14, color: Colors.textPrimary, lineHeight: 20 },
  creditHintBox: { backgroundColor: Colors.surface0, borderWidth: 1, borderColor: Colors.border },

  cancelButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
    backgroundColor: Colors.warning, borderRadius: Radius.lg, paddingVertical: 16, marginBottom: Spacing.lg,
  },
  cancelButtonLoading: { opacity: 0.6 },
  cancelButtonText: { color: Colors.white, fontSize: 16, fontWeight: '700' },

  // ── Success state ──────────────────────────────────────────────────────────
  successIconWrap: {
    width: 88, height: 88, borderRadius: 44,
    backgroundColor: Colors.successBg, alignItems: 'center', justifyContent: 'center',
    marginBottom: 20, marginTop: 8,
    borderWidth: 1, borderColor: Colors.success + '30',
  },
  successTitle: { fontSize: 24, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.3, marginBottom: 10 },
  successSub: { fontSize: 14, color: Colors.textSecondary, lineHeight: 20, textAlign: 'center', marginBottom: 28, paddingHorizontal: 8 },

  codeCard: {
    width: '100%', backgroundColor: Colors.surface0, borderRadius: Radius.xl,
    borderWidth: 1.5, borderColor: Colors.blue + '40',
    padding: Spacing.lg, marginBottom: 28,
  },
  codeCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  codeCardLabel: { fontSize: 12, fontWeight: '700', color: Colors.blue, letterSpacing: 0.5, textTransform: 'uppercase' },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  codeText: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary, letterSpacing: 1 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: Colors.blueSoft, borderRadius: Radius.md },
  copyBtnText: { fontSize: 13, fontWeight: '700', color: Colors.blue },
  codeMeta: { fontSize: 12, color: Colors.textMuted },

  homeBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: Colors.blue, borderRadius: Radius.lg, paddingVertical: 16, paddingHorizontal: 40,
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 5,
  },
  homeBtnText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
})
