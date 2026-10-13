import React, { useState } from 'react'
import {
  ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useI18n } from '../context/I18nContext'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'

interface Section {
  title: string
  body: string
}

const PRIVACY_SECTIONS: Section[] = [
  {
    title: 'Information We Collect',
    body: 'We collect your name, email address, and booking history to provide the Shortcut service. We also collect your device location (with your permission) to show nearby shops. We do not sell your personal data to third parties.',
  },
  {
    title: 'How We Use Your Information',
    body: 'Your information is used to: confirm and manage your bookings, send appointment reminders, improve the app experience, and respond to support requests. We may send push notifications related to your bookings if you grant permission.',
  },
  {
    title: 'Data Storage & Security',
    body: 'Your data is stored securely on Supabase infrastructure with row-level security. Passwords are hashed and never stored in plain text. We use HTTPS for all network communication.',
  },
  {
    title: 'Data Retention',
    body: 'Booking history is retained for 2 years. You may request deletion of your account and all associated data by contacting support@shortcutapp.co.',
  },
  {
    title: 'Third-Party Services',
    body: 'We use Supabase for database and authentication, and may use Expo services for push notifications. These services have their own privacy policies.',
  },
  {
    title: 'Your Rights',
    body: 'You have the right to access, correct, or delete your personal data at any time. Contact us at support@shortcutapp.co to exercise these rights.',
  },
]

const TERMS_SECTIONS: Section[] = [
  {
    title: 'Use of Service',
    body: 'Shortcut is a booking platform that connects users with barbers and beauty professionals. By using the app you agree to book appointments in good faith and to arrive on time or cancel with adequate notice.',
  },
  {
    title: 'Cancellation Policy',
    body: 'Cancellations made more than 1 hour before your appointment receive a personal promo code for the full deposit amount, valid for 1 year and redeemable only by you. Cancellations within 1 hour of the appointment forfeit the deposit with no credit issued. Repeated no-shows may result in account suspension.',
  },
  {
    title: 'Payments',
    body: 'A 10% booking deposit may be required to confirm your slot (after your free booking passes are used). The remainder is paid at the shop. Deposits are deducted from your total service cost.',
  },
  {
    title: 'Free Booking Passes',
    body: 'New users receive 10 free booking passes. Each confirmed booking uses one pass. Once all passes are used, the standard 10% deposit applies. Passes are non-transferable and tied to your account.',
  },
  {
    title: 'Shop & Service Accuracy',
    body: 'Shop availability, pricing, and service offerings are managed by individual shop owners. Shortcut is not responsible for discrepancies between listed and actual services.',
  },
  {
    title: 'Prohibited Use',
    body: 'You may not use Shortcut to spam bookings, attempt to defraud shops, or reverse-engineer the application. Violations will result in account termination.',
  },
  {
    title: 'Limitation of Liability',
    body: 'Shortcut is not liable for service quality disputes between users and shops. We facilitate bookings but do not employ the service providers.',
  },
  {
    title: 'Changes to Terms',
    body: 'We may update these terms at any time. Continued use of the app after changes constitutes acceptance. Material changes will be communicated via in-app notification.',
  },
]

function AccordionSection({ section }: { section: Section }) {
  const [open, setOpen] = useState(false)
  return (
    <TouchableOpacity
      style={styles.sectionItem}
      onPress={() => setOpen(!open)}
      activeOpacity={0.8}
    >
      <View style={styles.sectionRow}>
        <Text style={styles.sectionTitle}>{section.title}</Text>
        <Ionicons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={Colors.textMuted}
        />
      </View>
      {open && <Text style={styles.sectionBody}>{section.body}</Text>}
    </TouchableOpacity>
  )
}

type Tab = 'privacy' | 'terms'

export default function TermsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Terms'>>()
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<Tab>('terms')

  const sections = activeTab === 'terms' ? TERMS_SECTIONS : PRIVACY_SECTIONS

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={22} color={Colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('legalTitle')}</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.tabRow}>
        {(['terms', 'privacy'] as Tab[]).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.tab, activeTab === tab && styles.tabActive]}
            onPress={() => setActiveTab(tab)}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
              {tab === 'terms' ? t('termsAndConditions') : t('privacyPolicy')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.lastUpdated}>{t('lastUpdatedDate')}</Text>
        <View style={styles.card}>
          {sections.map((section, i) => (
            <View key={i}>
              {i > 0 && <View style={styles.divider} />}
              <AccordionSection section={section} />
            </View>
          ))}
        </View>
        <Text style={styles.contact}>
          {t('questionsContact')}{'\n'}
          <Text style={styles.contactEmail}>support@shortcutapp.co</Text>
        </Text>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  header: {
    backgroundColor: HEADER_BG,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
    paddingTop: Spacing.md,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: Colors.white,
    textAlign: 'center',
  },

  tabRow: {
    flexDirection: 'row',
    padding: Spacing.md,
    gap: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radius.md,
    alignItems: 'center',
    backgroundColor: Colors.surface1,
  },
  tabActive: { backgroundColor: Colors.blue },
  tabText: { fontSize: 12, fontWeight: '600', color: Colors.textMuted },
  tabTextActive: { color: Colors.white },

  content: { padding: Spacing.lg },
  lastUpdated: { fontSize: 12, color: Colors.textMuted, marginBottom: Spacing.md },

  card: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    marginBottom: Spacing.xl,
  },
  sectionItem: { padding: Spacing.lg },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.textPrimary, marginRight: 8 },
  sectionBody: {
    marginTop: 10,
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  divider: { height: 1, backgroundColor: Colors.borderSubtle, marginHorizontal: Spacing.lg },

  contact: {
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },
  contactEmail: { color: Colors.blue, fontWeight: '600' },
})
