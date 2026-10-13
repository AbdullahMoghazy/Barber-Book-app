import React, { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFavorites } from '../context/FavoritesContext'
import { useGender } from '../context/GenderContext'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import type { Lang } from '../lib/i18n'
import { useQueue } from '../context/QueueContext'
import { dbQuery } from '../lib/supabase'
import { getShopById, parseQueueQrPayload } from '../data/shops'
import { useShops } from '../context/ShopsContext'
import QRScanner from '../components/QRScanner'
import {
  BOOKING_REMINDER_MINUTES,
  getPushEnabledPref,
  getRemindersEnabledPref,
  requestNotificationPermission,
  setPushEnabledPref,
  setRemindersEnabledPref,
} from '../lib/notifications'
import { Colors, Radius, Spacing } from '../theme'
import appJson from '../app.json'

const HEADER_BG = '#0C1A3E'
const APP_VERSION: string = appJson?.expo?.version ?? '1.0.0'
const { width: SW } = Dimensions.get('window')

export default function SettingsScreen() {
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Settings'>>()
  const { t, lang, setLang } = useI18n()
  const { favoriteIds, removeFavorite } = useFavorites()
  const { gender, setGender } = useGender()
  const { user, updateProfile } = useAuth()
  const { activeQueue } = useQueue()
  const { shops } = useShops()
  const [push, setPushRaw]           = useState(true)
  const [reminders, setRemindersRaw] = useState(true)
  const [nameModalVisible, setNameModalVisible] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [scannerVisible, setScannerVisible] = useState(false)
  const reminderSummary = t('notificationsSubSummary', { a: String(BOOKING_REMINDER_MINUTES[0]), b: String(BOOKING_REMINDER_MINUTES[1]) })

  // Load persisted notification preferences
  useEffect(() => {
    Promise.all([getPushEnabledPref(), getRemindersEnabledPref()])
      .then(([pushEnabled, remindersEnabled]) => {
        setPushRaw(pushEnabled)
        setRemindersRaw(remindersEnabled)
      })
      .catch(() => {})
  }, [])

  const setPush = async (val: boolean) => {
    if (!val) {
      setPushRaw(false)
      await setPushEnabledPref(false).catch(() => {})
      return
    }

    const granted = await requestNotificationPermission()
    if (!granted) {
      setPushRaw(false)
      await setPushEnabledPref(false).catch(() => {})
      Alert.alert(t('notificationsDisabled'), t('notificationsDisabledMsg'))
      return
    }

    setPushRaw(true)
    await setPushEnabledPref(true).catch(() => {})
  }
  const setReminders = async (val: boolean) => {
    if (val && !push) {
      Alert.alert(t('turnOnNotifFirst'), t('remindersRequirePush'))
      return
    }
    setRemindersRaw(val)
    await setRemindersEnabledPref(val).catch(() => {})
  }

  const handleQRScan = async (data: string) => {
    setScannerVisible(false)
    try {
      const parsed = parseQueueQrPayload(data)
      const shopId = parsed?.shopId
      if (!shopId) { Alert.alert(t('invalidQR'), t('invalidQRMsg')); return }

      const localShop = getShopById(shopId)

      // Verify shop exists and is active — prevents joining queues for
      // arbitrary or inactive shop IDs embedded in a crafted QR code.
      const { data: serverShops } = await dbQuery<{ id: string; name: string; is_active: boolean }>(
        'shops',
        { id: `eq.${shopId}`, is_active: 'eq.true', select: 'id,name,is_active' },
      )
      const serverShop = serverShops?.[0]
      const shopName = serverShop?.name ?? localShop?.name ?? parsed?.shopName

      if (!serverShop || !serverShop.is_active) {
        Alert.alert(t('shopNotFound'), t('shopInactiveMsg'))
        return
      }
      if (activeQueue) {
        Alert.alert(t('alreadyInQueue'), t('alreadyInQueueMsg', { shopName: activeQueue.shopName }))
        return
      }
      // Route QR joins through GuestQueue so the shop is verified and the guest
      // flow can collect contact details when needed.
      navigation.navigate('GuestQueue', { shopId, shopName: shopName ?? shopId })
    } catch {
      Alert.alert(t('invalidQR'), t('invalidQRUnknown'))
    }
  }

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-18)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const favoritesList = shops.filter((s) => favoriteIds.has(s.id))

  const openNameModal = () => {
    setNameInput(user?.name ?? '')
    setNameModalVisible(true)
  }

  const saveUsername = async () => {
    const trimmed = nameInput.trim().slice(0, 60)
    if (trimmed.length < 2) {
      Alert.alert(t('invalidName'), t('invalidNameMsg'))
      return
    }
    await updateProfile({ name: trimmed })
    setNameModalVisible(false)
  }

  return (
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
        <Text style={styles.eyebrow}>SHORTCUT</Text>
        <Text style={styles.title}>{t('settings')}</Text>
      </Animated.View>

      {/* ── Username edit modal ── */}
      <Modal visible={nameModalVisible} transparent animationType="fade" onRequestClose={() => setNameModalVisible(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('displayName')}</Text>
            <Text style={styles.modalSub}>{t('displayNameSub')}</Text>
            <TextInput
              style={styles.modalInput}
              value={nameInput}
              onChangeText={setNameInput}
              placeholder={t('enterName')}
              placeholderTextColor={Colors.textMuted}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={saveUsername}
              maxLength={60}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setNameModalVisible(false)} activeOpacity={0.8}>
                <Text style={styles.modalCancelText}>{t('cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSave} onPress={saveUsername} activeOpacity={0.8}>
                <Text style={styles.modalSaveText}>{t('save')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('profile')}</Text>
          <TouchableOpacity style={styles.actionRow} onPress={openNameModal} activeOpacity={0.88}>
            <View style={[styles.actionIcon, { backgroundColor: '#EFF6FF' }]}>
              <Ionicons name="person-outline" size={22} color={Colors.blue} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>{t('displayName')}</Text>
              <Text style={styles.actionSub}>{user?.name ?? t('notSet')}</Text>
            </View>
            <Ionicons name="pencil-outline" size={18} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Personalization */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('personalization')}</Text>
          <View style={styles.card}>
            <View style={styles.preferenceBlock}>
              <View>
                <Text style={styles.cardTitle}>{t('experienceMode')}</Text>
                <Text style={styles.cardSub}>{t('experienceModeSub')}</Text>
              </View>
              <View style={styles.genderToggle}>
                {(['male', 'female'] as const).map((g) => {
                  const active = gender === g
                  const color  = g === 'male' ? Colors.male : Colors.female
                  return (
                    <TouchableOpacity
                      key={g}
                      style={[styles.genderPill, active && { backgroundColor: color, borderColor: color }]}
                      onPress={() => setGender(g)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name={g === 'male' ? 'man' : 'woman'} size={14} color={active ? Colors.white : Colors.textMuted} />
                      <Text style={[styles.genderPillText, active && { color: Colors.white }]}>
                        {g === 'male' ? t('male') : t('female')}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
            </View>
          </View>
        </View>

        {/* Language */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('language')}</Text>
          <View style={styles.card}>
            {(['en', 'ar'] as Lang[]).map((l, i) => (
              <React.Fragment key={l}>
                {i > 0 && <View style={styles.cardDivider} />}
                <TouchableOpacity
                  style={styles.langRow}
                  onPress={() => { void setLang(l) }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.langLabel}>{l === 'en' ? t('english') : t('arabic')}</Text>
                  {lang === l && <Ionicons name="checkmark-circle" size={20} color={Colors.blue} />}
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </View>
        </View>

        {/* Notifications */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('notifications')}</Text>
          <View style={styles.card}>
            <View style={styles.toggleRow}>
              <View style={styles.toggleIcon}><Ionicons name="notifications-outline" size={18} color={Colors.blue} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>{t('bookingUpdates')}</Text>
                <Text style={styles.toggleSub}>{t('bookingUpdatesSub')}</Text>
              </View>
              <Switch
                value={push}
                onValueChange={(value) => { void setPush(value) }}
                trackColor={{ false: Colors.surface3, true: Colors.blueDark }}
                thumbColor={push ? Colors.blue : Colors.textMuted}
              />
            </View>
            <View style={styles.cardDivider} />
            <View style={[styles.toggleRow, !push && styles.toggleRowDisabled]}>
              <View style={styles.toggleIcon}><Ionicons name="alarm-outline" size={18} color={Colors.blue} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>{t('appointmentRem')}</Text>
                <Text style={styles.toggleSub}>{reminderSummary}</Text>
              </View>
              <Switch
                value={reminders}
                onValueChange={(value) => { void setReminders(value) }}
                disabled={!push}
                trackColor={{ false: Colors.surface3, true: Colors.blueDark }}
                thumbColor={reminders ? Colors.blue : Colors.textMuted}
              />
            </View>
          </View>
        </View>

        {/* Saved places */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('savedPlaces')}</Text>
          {favoritesList.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="heart-outline" size={26} color={Colors.textMuted} />
              <Text style={styles.emptyText}>{t('noSavedPlaces')}</Text>
              <Text style={styles.emptySub}>{t('savedPlacesHint')}</Text>
            </View>
          ) : (
            <View style={styles.card}>
              {favoritesList.map((shop, i) => (
                <React.Fragment key={shop.id}>
                  {i > 0 && <View style={styles.cardDivider} />}
                  <View style={styles.favRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.favName}>{shop.name}</Text>
                      <Text style={styles.favMeta}>{shop.location}</Text>
                    </View>
                    <TouchableOpacity onPress={() => removeFavorite(shop.id)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <Ionicons name="heart-dislike-outline" size={20} color={Colors.error} />
                    </TouchableOpacity>
                  </View>
                </React.Fragment>
              ))}
            </View>
          )}
        </View>

        {/* Queue */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('queue')}</Text>
          <TouchableOpacity style={styles.actionRow} onPress={() => setScannerVisible(true)} activeOpacity={0.88}>
            <View style={styles.actionIcon}>
              <Ionicons name="qr-code-outline" size={22} color={Colors.blue} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>{t('scanQrCode')}</Text>
              <Text style={styles.actionSub}>{t('scanQrCodeSub')}</Text>
            </View>
            <Ionicons name="camera-outline" size={20} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Security */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('security')}</Text>
          <TouchableOpacity style={styles.actionRow} onPress={() => navigation.navigate('ChangePassword')} activeOpacity={0.88}>
            <View style={[styles.actionIcon, { backgroundColor: '#F5F3FF' }]}>
              <Ionicons name="lock-closed-outline" size={22} color="#7C3AED" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>{t('changePassword')}</Text>
              <Text style={styles.actionSub}>{t('changePasswordSub')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Support */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('helpSupport')}</Text>
          <TouchableOpacity style={styles.actionRow} onPress={() => navigation.navigate('HelpSupport')} activeOpacity={0.88}>
            <View style={[styles.actionIcon, { backgroundColor: '#F0FDF4' }]}>
              <Ionicons name="help-circle-outline" size={22} color={Colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.actionLabel}>{t('helpSupport')}</Text>
              <Text style={styles.actionSub}>{t('helpSupportSub')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* App info */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('app')}</Text>
          <View style={styles.card}>
            {[
              { label: t('version'), value: APP_VERSION },
              { label: t('region'), value: t('regionValue') },
            ].map((row, i) => (
              <React.Fragment key={row.label}>
                {i > 0 && <View style={styles.cardDivider} />}
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{row.label}</Text>
                  <Text style={styles.infoValue}>{row.value}</Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* ── QR Scanner modal ── */}
      <Modal visible={scannerVisible} animationType="slide" onRequestClose={() => setScannerVisible(false)}>
        <View style={{ flex: 1, backgroundColor: Colors.black }}>
          <QRScanner onScan={handleQRScan} />
          <TouchableOpacity
            style={[styles.scanCloseBtn, { top: insets.top + 16 }]}
            onPress={() => setScannerVisible(false)}
            activeOpacity={0.85}
          >
            <Ionicons name="close" size={26} color={Colors.white} />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Header ────────────────────────────────────────────────────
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

  scroll: { flex: 1 },
  content: { padding: Spacing.xl, paddingTop: Spacing.xxl },
  section: { marginBottom: Spacing.xxl },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: Spacing.sm,
  },

  card: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  preferenceBlock: { padding: Spacing.lg, gap: Spacing.lg },
  cardTitle: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  cardSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  genderToggle: { flexDirection: 'row', gap: 8 },
  genderPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface2,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 5,
  },
  genderPillText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },

  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
    gap: Spacing.md,
  },
  toggleRowDisabled: { opacity: 0.5 },
  toggleIcon: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleLabel: { fontSize: 15, fontWeight: '500', color: Colors.textPrimary },
  toggleSub: { fontSize: 12, color: Colors.textMuted, marginTop: 1 },
  cardDivider: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
    marginLeft: Spacing.lg + 34 + Spacing.md,
  },

  emptyCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xxxl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
  emptySub: { fontSize: 13, color: Colors.textMuted },

  favRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
  },
  favName: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  favMeta: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },

  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  actionIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.lg,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  actionSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },

  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
  },
  infoLabel: { fontSize: 15, color: Colors.textPrimary },
  infoValue: { fontSize: 15, color: Colors.textMuted },

  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: 16,
  },
  langLabel: { fontSize: 15, fontWeight: '500', color: Colors.textPrimary },

  // ── Username modal ────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
  },
  modalCard: {
    width: '100%',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  modalSub: { fontSize: 13, color: Colors.textMuted, marginBottom: Spacing.lg },
  modalInput: {
    backgroundColor: Colors.surface2,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.textPrimary,
    marginBottom: Spacing.lg,
  },
  modalActions: { flexDirection: 'row', gap: Spacing.md },
  modalCancel: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface2,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalCancelText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
  modalSave: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radius.lg,
    backgroundColor: Colors.blue,
    alignItems: 'center',
  },
  modalSaveText: { fontSize: 15, fontWeight: '700', color: Colors.white },

  scanCloseBtn: {
    position: 'absolute',
    right: Spacing.xl,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
})
