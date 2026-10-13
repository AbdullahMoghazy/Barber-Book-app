import React, { useState, useCallback, useEffect, useRef } from 'react'
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import { Colors, Radius, Spacing } from '../theme'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import { dbInsert, auth } from '../lib/supabase'
import appJson from '../app.json'

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')
const APP_VERSION: string = appJson?.expo?.version ?? '1.0.0'
const SUPPORT_EMAIL = 'support@shortcutapp.co'
const PRIVACY_URL = 'https://shortcutapp.co/privacy'
const TERMS_URL = 'https://shortcutapp.co/terms'

const FAQ_ITEMS = [
  {
    q: 'How do I book an appointment?',
    a: 'Tap any shop on the Home or Map screen, select a service and barber, then pick a time slot. Complete checkout to confirm your booking.',
  },
  {
    q: 'Can I cancel a booking?',
    a: 'Yes. Go to My Bookings in the Profile screen and tap Cancel. Cancellations made more than 1 hour before your appointment receive a personal promo credit code for the deposit amount. Cancellations within 1 hour are non-refundable.',
  },
  {
    q: 'How do loyalty points work?',
    a: 'You earn 1 point for every completed booking. Points can be redeemed in the Points screen for rewards like free haircuts, priority queue access, and discounts.',
  },
  {
    q: 'What is the Walk-in Queue?',
    a: "The Walk-in Queue lets you join a live queue at a shop without booking in advance. Scan the QR code at the shop or tap \"Walk-in\" on a shop's page.",
  },
  {
    q: 'Do promo codes expire?',
    a: "Yes. Promo codes earned through rewards expire exactly 1 month after they are generated. You'll see the expiry date on each code.",
  },
  {
    q: 'How do I update my profile?',
    a: 'Go to Profile → tap your name or avatar to edit personal information including your display name and preferences.',
  },
  {
    q: 'Is my payment information secure?',
    a: 'All payment processing is handled by certified PCI-DSS compliant providers. Shortcut never stores your full card number on our servers.',
  },
  {
    q: 'How do I change my service gender preference?',
    a: 'Go to Settings → Experience Mode, or tap the toggle in the Profile screen. This filters shops and services relevant to your preference.',
  },
]

type FeedbackType = 'feedback' | 'report' | null

function FAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  const anim = useRef(new Animated.Value(0)).current

  const toggle = () => {
    Animated.timing(anim, {
      toValue: open ? 0 : 1,
      duration: 200,
      useNativeDriver: false,
    }).start()
    setOpen(!open)
  }

  return (
    <TouchableOpacity style={styles.faqItem} onPress={toggle} activeOpacity={0.8}>
      <View style={styles.faqRow}>
        <Text style={styles.faqQ}>{q}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textMuted} />
      </View>
      {open && <Text style={styles.faqA}>{a}</Text>}
    </TouchableOpacity>
  )
}

export default function HelpSupportScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'HelpSupport'>>()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const { t } = useI18n()

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-18)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const copiedTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null)
  const submittingRef   = useRef(false)
  useEffect(() => () => { if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current) }, [])

  const [activeForm, setActiveForm] = useState<FeedbackType>(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [copied, setCopied] = useState(false)

  const filteredFAQ = FAQ_ITEMS.filter(
    (item) =>
      !searchQuery ||
      item.q.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.a.toLowerCase().includes(searchQuery.toLowerCase()),
  )

  const handleCopyEmail = useCallback(async () => {
    await Clipboard.setStringAsync(SUPPORT_EMAIL)
    setCopied(true)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000)
  }, [])

  const handleEmailSupport = useCallback(() => {
    const subject = encodeURIComponent('Shortcut App Support')
    const body = encodeURIComponent(`Hi Shortcut Support,\n\n[Describe your issue here]\n\nApp Version: ${APP_VERSION}\nUser: ${user?.email ?? 'Guest'}`)
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`).catch(() => {
      Alert.alert('Cannot open email', `Please email us at ${SUPPORT_EMAIL}`)
    })
  }, [user])

  const handleSubmitForm = useCallback(async () => {
    if (!message.trim()) {
      Alert.alert('Empty message', 'Please enter a message before submitting.')
      return
    }
    if (submittingRef.current) return
    submittingRef.current = true
    setSending(true)
    try {
      const { error } = await dbInsert(
        'support_tickets',
        {
          user_id: user?.id ?? null,
          user_email: user?.email ?? null,
          type: activeForm,
          message: message.trim().slice(0, 2000),
          app_version: APP_VERSION,
          platform: Platform.OS,
          created_at: new Date().toISOString(),
          status: 'open',
        },
      )
      if (error) {
        Alert.alert('Failed to send', 'Please try again or email us directly at ' + SUPPORT_EMAIL)
        return
      }
      setMessage('')
      setActiveForm(null)
      Alert.alert(
        activeForm === 'report' ? 'Problem reported' : 'Feedback sent',
        'Thank you! Our team will review your message and get back to you within 24 hours.',
      )
    } catch {
      Alert.alert('Failed to send', 'Please try again or email us directly at ' + SUPPORT_EMAIL)
    } finally {
      setSending(false)
      submittingRef.current = false
    }
  }, [message, activeForm, user])

  const openUrl = (url: string) => {
    Linking.openURL(url).catch(() => Alert.alert('Could not open link', 'Please visit ' + url))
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
            <Svg width={SW} height={150}>
              <Circle cx={SW + 10} cy={-10} r={160} fill="rgba(255,255,255,0.034)" />
              <Circle cx={-16} cy={150} r={120} fill="rgba(255,255,255,0.025)" />
              <Circle cx={SW * 0.6} cy={70} r={200} fill="rgba(59,130,246,0.065)" />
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
          <View style={styles.headerIconWrap}>
            <Ionicons name="headset" size={24} color={Colors.white} />
          </View>
          <Text style={styles.title}>{t('helpSupport')}</Text>
          <Text style={styles.headerSub}>{t('helpSubtitle')}</Text>
        </Animated.View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Quick Actions */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t('helpContactTitle')}</Text>
            <View style={styles.contactGrid}>
              <TouchableOpacity style={styles.contactCard} onPress={handleEmailSupport} activeOpacity={0.8}>
                <View style={[styles.contactIcon, { backgroundColor: Colors.blueSoft }]}>
                  <Ionicons name="mail" size={20} color={Colors.blue} />
                </View>
                <Text style={styles.contactTitle}>{t('emailSupport')}</Text>
                <Text style={styles.contactSub}>{t('replyIn24h')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.contactCard}
                onPress={() => setActiveForm(activeForm === 'feedback' ? null : 'feedback')}
                activeOpacity={0.8}
              >
                <View style={[styles.contactIcon, { backgroundColor: Colors.successBg }]}>
                  <Ionicons name="chatbubble-ellipses" size={20} color={Colors.success} />
                </View>
                <Text style={styles.contactTitle}>{t('sendFeedbackAction')}</Text>
                <Text style={styles.contactSub}>{t('helpUsImprove')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.contactCard}
                onPress={() => setActiveForm(activeForm === 'report' ? null : 'report')}
                activeOpacity={0.8}
              >
                <View style={[styles.contactIcon, { backgroundColor: Colors.errorBg }]}>
                  <Ionicons name="flag" size={20} color={Colors.error} />
                </View>
                <Text style={styles.contactTitle}>{t('reportProblem')}</Text>
                <Text style={styles.contactSub}>{t('tellUsWhatsWrong')}</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.contactCard} onPress={handleCopyEmail} activeOpacity={0.8}>
                <View style={[styles.contactIcon, { backgroundColor: Colors.surface2 }]}>
                  <Ionicons name={copied ? 'checkmark' : 'copy'} size={20} color={copied ? Colors.success : Colors.textSecondary} />
                </View>
                <Text style={styles.contactTitle}>{t('copyEmail')}</Text>
                <Text style={[styles.contactSub, copied && { color: Colors.success }]}>
                  {copied ? t('copied') : SUPPORT_EMAIL}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Feedback / Report Form */}
          {activeForm && (
            <View style={styles.section}>
              <View style={styles.formCard}>
                <Text style={styles.formTitle}>
                  {activeForm === 'feedback' ? '💬 Send Feedback' : '🚩 Report a Problem'}
                </Text>
                <Text style={styles.formSub}>
                  {activeForm === 'feedback'
                    ? 'Share what you love or what could be better.'
                    : "Describe the issue you encountered and we'll investigate."}
                </Text>
                <TextInput
                  style={styles.formInput}
                  placeholder={
                    activeForm === 'feedback'
                      ? 'What do you think about Shortcut?'
                      : 'What happened? Please be as specific as possible.'
                  }
                  placeholderTextColor={Colors.textMuted}
                  multiline
                  numberOfLines={5}
                  value={message}
                  onChangeText={setMessage}
                  textAlignVertical="top"
                />
                <View style={styles.formActions}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => { setActiveForm(null); setMessage('') }}
                  >
                    <Text style={styles.cancelBtnText}>{t('cancel')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitBtn, sending && { opacity: 0.6 }]}
                    onPress={handleSubmitForm}
                    disabled={sending}
                  >
                    {sending
                      ? <ActivityIndicator size="small" color={Colors.white} />
                      : <Text style={styles.submitBtnText}>{t('submit')}</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* FAQ */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t('helpFaqTitle')}</Text>
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={16} color={Colors.textMuted} style={{ marginRight: 8 }} />
              <TextInput
                style={styles.searchInput}
                placeholder={t('helpFaqSearch')}
                placeholderTextColor={Colors.textMuted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.faqList}>
              {filteredFAQ.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="search-outline" size={32} color={Colors.textMuted} />
                  <Text style={styles.emptyText}>{t('noFaqResults', { q: searchQuery })}</Text>
                  <Text style={styles.emptySub}>{t('tryDifferentKeywords')}</Text>
                </View>
              ) : (
                filteredFAQ.map((item) => <FAQItem key={item.q} q={item.q} a={item.a} />)
              )}
            </View>
          </View>

          {/* Legal */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t('legal')}</Text>
            <View style={styles.card}>
              <TouchableOpacity style={styles.legalRow} onPress={() => openUrl(PRIVACY_URL)} activeOpacity={0.8}>
                <Ionicons name="shield-checkmark-outline" size={18} color={Colors.blue} />
                <Text style={styles.legalText}>{t('privacyPolicy')}</Text>
                <Ionicons name="open-outline" size={14} color={Colors.textMuted} />
              </TouchableOpacity>
              <View style={styles.legalDivider} />
              <TouchableOpacity style={styles.legalRow} onPress={() => openUrl(TERMS_URL)} activeOpacity={0.8}>
                <Ionicons name="document-text-outline" size={18} color={Colors.blue} />
                <Text style={styles.legalText}>{t('termsConditions')}</Text>
                <Ionicons name="open-outline" size={14} color={Colors.textMuted} />
              </TouchableOpacity>
            </View>
          </View>

          {/* App Info */}
          <View style={styles.appInfo}>
            <Text style={styles.appInfoVersion}>Shortcut v{APP_VERSION}</Text>
            <Text style={styles.appInfoPlatform}>{Platform.OS === 'ios' ? 'iOS' : 'Android'} · Build {APP_VERSION}</Text>
            <Text style={styles.appInfoCopy}>© 2025 Shortcut Technologies. All rights reserved.</Text>
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  scroll: { flex: 1 },

  // ── Header ────────────────────────────────────────────────────
  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: Spacing.xl,
    paddingBottom: 24,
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
    marginBottom: 12,
  },
  headerIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: { fontSize: 26, fontWeight: '800', color: Colors.white, letterSpacing: -0.5, marginBottom: 4 },
  headerSub: { fontSize: 13, color: 'rgba(255,255,255,0.52)' },

  section: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.xxl },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: Spacing.md,
  },

  contactGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  contactCard: {
    width: '47.5%',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  contactIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  contactTitle: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2, textAlign: 'center' },
  contactSub: { fontSize: 11, color: Colors.textMuted, textAlign: 'center' },

  formCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  formTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  formSub: { fontSize: 13, color: Colors.textSecondary, marginBottom: 14, lineHeight: 18 },
  formInput: {
    backgroundColor: Colors.surface1,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    fontSize: 14,
    color: Colors.textPrimary,
    minHeight: 100,
    marginBottom: 14,
  },
  formActions: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface2,
  },
  cancelBtnText: { fontSize: 14, fontWeight: '600', color: Colors.textSecondary },
  submitBtn: {
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: Radius.lg,
    backgroundColor: Colors.blue,
    minWidth: 80,
    alignItems: 'center',
  },
  submitBtnText: { fontSize: 14, fontWeight: '700', color: Colors.white },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.textPrimary },

  faqList: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  faqItem: { padding: Spacing.lg, borderBottomWidth: 1, borderBottomColor: Colors.borderSubtle },
  faqRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  faqQ: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.textPrimary, lineHeight: 20 },
  faqA: { marginTop: 10, fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },

  emptyState: { padding: Spacing.xxxl, alignItems: 'center', gap: 8 },
  emptyText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
  emptySub: { fontSize: 13, color: Colors.textMuted, textAlign: 'center' },

  card: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  legalRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: Spacing.lg },
  legalText: { flex: 1, fontSize: 14, fontWeight: '500', color: Colors.textPrimary },
  legalDivider: { height: 1, backgroundColor: Colors.borderSubtle, marginLeft: Spacing.lg + 18 + 12 },

  appInfo: { paddingTop: Spacing.xxxl, paddingBottom: Spacing.lg, alignItems: 'center', gap: 4 },
  appInfoVersion: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  appInfoPlatform: { fontSize: 12, color: Colors.textMuted },
  appInfoCopy: { fontSize: 11, color: Colors.textMuted, marginTop: 4 },
})
