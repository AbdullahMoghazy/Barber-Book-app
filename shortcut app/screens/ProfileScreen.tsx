import React, { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Animated,
  ActivityIndicator,
  Dimensions,
  Easing,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { Image } from 'expo-image'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as ImagePicker from 'expo-image-picker'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useAuth } from '../context/AuthContext'
import { useBooking } from '../context/BookingContext'
import { useI18n } from '../context/I18nContext'
import { auth, dbQuery, supabase } from '../lib/supabase'
import { getBookingStatusTone, isUpcomingBooking } from '../lib/bookingState'
import { getShopById } from '../data/shops'
import type { ShopWithDistance } from '../data/shops'
import { Colors, Radius, Spacing } from '../theme'
import { reviewedIdsKey } from '../lib/localDataKeys'

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')

type IoniconName = React.ComponentProps<typeof Ionicons>['name']

function NavRow({ icon, label, sub, onPress, danger }: {
  icon: IoniconName; label: string; sub?: string; onPress: () => void; danger?: boolean
}) {
  return (
    <TouchableOpacity style={styles.navRow} onPress={onPress} activeOpacity={0.72}>
      <View style={[styles.navIconWrap, danger && styles.navIconWrapDanger]}>
        <Ionicons name={icon} size={16} color={danger ? Colors.error : Colors.blue} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.navLabel, danger && styles.navLabelDanger]}>{label}</Text>
        {sub ? <Text style={styles.navSub}>{sub}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={14} color={Colors.textMuted} />
    </TouchableOpacity>
  )
}

export default function ProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const { user, isSignedIn, signOut, updateProfile, uploadPhoto, deleteAccount } = useAuth()
  const { bookings, lastBooking } = useBooking()
  const _now = new Date()
  const TODAY = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}-${String(_now.getDate()).padStart(2, '0')}`
  const { t, lang, setLang } = useI18n()
  const insets = useSafeAreaInsets()
  const [refreshing, setRefreshing]   = React.useState(false)
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(new Set())
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [avatarUri, setAvatarUri] = useState<string | null>(null)
  const signedUrlTimestampRef = useRef<number>(0)

  useEffect(() => {
    if (!user?.photoUri) { setAvatarUri(null); return }
    if (user.photoUri.startsWith('https://')) { setAvatarUri(user.photoUri); return }
    const now = Date.now()
    if (avatarUri && now - signedUrlTimestampRef.current < 55 * 60 * 1000) return
    supabase.storage.from('authenticated').createSignedUrl(user.photoUri, 3600)
      .then(({ data }) => {
        if (data?.signedUrl) {
          setAvatarUri(data.signedUrl)
          signedUrlTimestampRef.current = Date.now()
        }
      })
      .catch(() => {})
  }, [user?.photoUri])

  useFocusEffect(
    React.useCallback(() => {
      AsyncStorage.getItem(reviewedIdsKey(user?.id))
        .then((raw) => { setReviewedIds(new Set(raw ? JSON.parse(raw) : [])) })
        .catch(() => {})
    }, [user?.id]),
  )

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-22)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true)
    // Re-read reviewed IDs from local storage
    const raw = await AsyncStorage.getItem(reviewedIdsKey(user?.id)).catch(() => null)
    setReviewedIds(new Set(raw ? JSON.parse(raw) : []))
    // Re-sync profile name from Supabase so pull-to-refresh shows real server data
    try {
      const session = await auth.getSession()
      if (session) {
        const { data } = await dbQuery<{ full_name: string }>(
          'profiles',
          { id: `eq.${session.user.id}`, select: 'full_name' },
        )
        const serverName = data?.[0]?.full_name
        if (serverName) updateProfile({ name: serverName })
      }
    } catch (err) { if (typeof __DEV__ !== "undefined" && __DEV__) console.warn("[shortcut]", err) }
    setRefreshing(false)
  }, [updateProfile])

  const handleSignOut = () => {
    Alert.alert(t('signOut'), t('signOutConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('signOut'), style: 'destructive', onPress: signOut },
    ])
  }

  const handlePickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      })

      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0]
        if (!asset.base64) {
          Alert.alert('Error', 'Could not read photo data. Please try again.')
          return
        }
        setUploadingPhoto(true)
        const res = await uploadPhoto(asset.base64)
        setUploadingPhoto(false)
        if (!res.ok) {
          Alert.alert('Upload failed', res.error || 'Could not upload photo')
        } else {
          Alert.alert('Success', 'Profile photo updated')
        }
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to pick image')
      setUploadingPhoto(false)
    }
  }

  const initials = user?.name
    ? user.name.split(' ').map((w: string) => w[0]).slice(0, 2).join('').toUpperCase()
    : '?'

  if (!isSignedIn) {
    return (
      <View style={styles.root}>
        {/* Guest dark hero */}
        <Animated.View
          style={[
            styles.guestHero,
            { paddingTop: insets.top + 32 },
            { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
          ]}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={SW} height={320}>
              <Circle cx={SW + 16} cy={-20} r={180} fill="rgba(255,255,255,0.034)" />
              <Circle cx={-20} cy={320} r={150} fill="rgba(255,255,255,0.025)" />
              <Circle cx={SW * 0.5} cy={140} r={240} fill="rgba(59,130,246,0.07)" />
            </Svg>
          </View>
          <View style={styles.guestCircle}>
            <Ionicons name="person" size={40} color="rgba(255,255,255,0.8)" />
          </View>
          <Text style={styles.guestTitle}>{t('welcomeGuest')}</Text>
          <Text style={styles.guestSub}>{t('guestSub')}</Text>
        </Animated.View>

        {/* CTA on light bg */}
        <View style={styles.guestCta}>
          <TouchableOpacity
            style={styles.signInBtn}
            onPress={() => navigation.navigate('Login')}
            activeOpacity={0.88}
          >
            <Text style={styles.signInBtnText}>{t('signInOrCreate')}</Text>
          </TouchableOpacity>
          <Text style={styles.guestNote}>{t('guestNote')}</Text>
        </View>
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: Colors.bg }}>
      {/* ── Premium hero header ── */}
      <Animated.View
        style={[
          styles.heroHeader,
          { paddingTop: insets.top + 20 },
          { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
        ]}
      >
        {/* Decorative orbs */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={SW} height={340}>
            <Circle cx={SW + 16} cy={-20} r={190} fill="rgba(255,255,255,0.034)" />
            <Circle cx={-24} cy={340} r={160} fill="rgba(255,255,255,0.025)" />
            <Circle cx={SW * 0.5} cy={160} r={270} fill="rgba(59,130,246,0.07)" />
            <Circle cx={36} cy={52} r={48} fill="rgba(255,255,255,0.02)" />
          </Svg>
        </View>

        {/* Avatar */}
        <TouchableOpacity 
          style={styles.avatarWrap} 
          onPress={handlePickImage}
          disabled={uploadingPhoto}
          activeOpacity={0.8}
        >
          {uploadingPhoto && (
            <ActivityIndicator
              size="large"
              color={Colors.blue}
              style={{ position: 'absolute', zIndex: 10 }}
            />
          )}
          {avatarUri ? (
            <Image source={{ uri: avatarUri }} style={[styles.avatar, uploadingPhoto && { opacity: 0.5 }]} contentFit="cover" cachePolicy="memory-disk" />
          ) : (
            <View style={[styles.avatarFallback, uploadingPhoto && { opacity: 0.5 }]}>
              <Text style={styles.initials}>{initials}</Text>
            </View>
          )}
          <View style={styles.editDot}>
            <Ionicons name="camera" size={10} color={Colors.white} />
          </View>
        </TouchableOpacity>

        <Text style={styles.heroName}>{user?.name}</Text>
        <Text style={styles.heroEmail}>{user?.email}</Text>

        {/* Glass stats card */}
        <View style={styles.statsCard}>
          <View style={styles.statItem}>
            <Text style={styles.statVal}>{bookings.length}</Text>
            <Text style={styles.statLabel}>{t('bookingsLabel')}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statVal}>{bookings.filter((b: any) =>
              isUpcomingBooking(b, TODAY)
            ).length}</Text>
            <Text style={styles.statLabel}>{t('upcoming')}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statVal}>{bookings.filter((b: any) =>
              getBookingStatusTone(b, TODAY) === 'completed'
            ).length}</Text>
            <Text style={styles.statLabel}>{t('completedLabel')}</Text>
          </View>
        </View>
      </Animated.View>

      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.blue} colors={[Colors.blue]} />}
        contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
        showsVerticalScrollIndicator={false}
      >
      {/* ── Body ── */}
      <View style={styles.body}>
        {/* Quick rebook — only shown when the shop still exists in static data */}
        {lastBooking && getShopById(lastBooking.shopId) ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('quickRebook')}</Text>
            <TouchableOpacity
              style={styles.rebookCard}
              onPress={() => navigation.navigate('Booking', { shop: getShopById(lastBooking.shopId) as ShopWithDistance })}
              activeOpacity={0.85}
            >
              <View style={styles.rebookIcon}>
                <Ionicons name="repeat" size={20} color={Colors.blue} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rebookService}>{lastBooking.serviceLabel}</Text>
                <Text style={styles.rebookShop}>{lastBooking.shopName}</Text>
                {lastBooking.barberName ? (
                  <Text style={styles.rebookBarber}>{t('with')} {lastBooking.barberName}</Text>
                ) : null}
              </View>
              <View style={styles.rebookArrow}>
                <Ionicons name="arrow-forward" size={16} color={Colors.blue} />
              </View>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Recent bookings */}
        {bookings.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('recentBookings')}</Text>
              <TouchableOpacity onPress={() => navigation.navigate('BookingHistory', {})} activeOpacity={0.7}>
                <Text style={styles.sectionViewAll}>{t('viewAll')}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.menuCard}>
              {bookings
                .slice()
                .sort((a: any, b: any) => (b.dateKey ?? '').localeCompare(a.dateKey ?? ''))
                .slice(0, 5)
                .map((b: any, idx: number, arr: any[]) => {
                  const isPast      = (b.dateKey ?? '') < TODAY
                  const isCancelled = b.status === 'cancelled'
                  const reviewed    = reviewedIds.has(b.id)
                  return (
                    <View key={b.id}>
                      {idx > 0 && <View style={styles.separator} />}
                      <View style={styles.bookingRow}>
                        <View style={[
                          styles.bookingIconWrap,
                          isCancelled ? styles.bookingIconCancelled :
                          isPast      ? styles.bookingIconPast      : styles.bookingIconUpcoming,
                        ]}>
                          <Ionicons
                            name={isCancelled ? 'close-circle-outline' : isPast ? 'checkmark-circle-outline' : 'time-outline'}
                            size={16}
                            color={isCancelled ? Colors.error : isPast ? Colors.success : Colors.blue}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.bookingService} numberOfLines={1}>
                            {b.serviceLabel || 'Booking'}
                          </Text>
                          <Text style={styles.bookingMeta} numberOfLines={1}>
                            {b.shopName ?? b.shopId}
                            {b.dateKey ? `  ·  ${b.dateKey}` : ''}
                          </Text>
                        </View>
                        {isCancelled && (
                          <View style={styles.cancelledBadge}>
                            <Text style={styles.cancelledText}>{t('cancelledStatus')}</Text>
                          </View>
                        )}
                        {!isCancelled && isPast && !reviewed && (
                          <TouchableOpacity
                            style={styles.rateBtn}
                            onPress={() =>
                              navigation.navigate('Review', {
                                bookingId:    b.id,
                                shopId:       b.shopId,
                                shopName:     b.shopName ?? b.shopId,
                                barberName:   b.barberName ?? b.barberId,
                                serviceLabel: b.serviceLabel,
                                dateKey:      b.dateKey,
                              })
                            }
                            activeOpacity={0.8}
                          >
                            <Ionicons name="star-outline" size={12} color="#F59E0B" />
                            <Text style={styles.rateBtnText}>{t('rate')}</Text>
                          </TouchableOpacity>
                        )}
                        {!isCancelled && isPast && reviewed && (
                          <View style={styles.reviewedBadge}>
                            <Ionicons name="star" size={11} color="#F59E0B" />
                            <Text style={styles.reviewedText}>{t('reviewed')}</Text>
                          </View>
                        )}
                        {!isCancelled && !isPast && (
                          <View style={styles.upcomingBadge}>
                            <Text style={styles.upcomingText}>{t('upcoming')}</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  )
                })}
            </View>
          </View>
        )}

        {/* Menu */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('settings')}</Text>
          <View style={styles.menuCard}>
            <NavRow icon="settings-outline" label={t('settings')} sub={t('helpSupportSub').split(',')[0]} onPress={() => navigation.navigate('Settings')} />
            <View style={styles.separator} />
            <NavRow icon="language-outline" label={t('language')} sub={lang === 'ar' ? t('arabic') : t('english')} onPress={() => setLang(lang === 'ar' ? 'en' : 'ar')} />
            <View style={styles.separator} />
            <NavRow icon="help-circle-outline" label={t('helpSupport')} onPress={() => navigation.navigate('HelpSupport')} />
            <View style={styles.separator} />
            <NavRow icon="document-text-outline" label={t('legal')} sub={t('termsPrivacy')} onPress={() => navigation.navigate('Terms')} />
            <View style={styles.separator} />
            <NavRow icon="log-out-outline" label={t('signOut')} onPress={handleSignOut} danger />
            <View style={styles.separator} />
            <NavRow
              icon="trash-outline"
              label={t('deleteAccount')}
              sub={t('deleteAccountSub')}
              onPress={() => Alert.alert(
                t('deleteAccount'),
                t('deleteAccountMsg'),
                [
                  { text: t('cancel'), style: 'cancel' },
                  {
                    text: t('deleteMyAccount'),
                    style: 'destructive',
                    onPress: async () => {
                      const { ok, error } = await deleteAccount()
                      if (!ok) Alert.alert(t('error'), error || 'Could not delete account. Please contact support.')
                    },
                  },
                ],
              )}
              danger
            />
          </View>
        </View>

        <Text style={styles.version}>Shortcut · v1.4.2</Text>
      </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Guest state ───────────────────────────────────────────────
  guestHero: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: 32,
    paddingBottom: 40,
    alignItems: 'center',
    overflow: 'hidden',
  },
  guestCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  guestTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.white,
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: 10,
  },
  guestSub: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    lineHeight: 22,
  },
  guestCta: {
    paddingHorizontal: 28,
    paddingTop: 28,
    alignItems: 'center',
    gap: 14,
  },
  signInBtn: {
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 15,
    paddingHorizontal: 32,
    width: '100%',
    alignItems: 'center',
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  signInBtnText: { color: Colors.white, fontSize: 15, fontWeight: '700' },
  guestNote: { fontSize: 12, color: Colors.textMuted },

  // ── Hero header ───────────────────────────────────────────────
  heroHeader: {
    backgroundColor: HEADER_BG,
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 28,
    overflow: 'hidden',
  },
  avatarWrap: { position: 'relative', marginBottom: 14 },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  avatarFallback: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontSize: 30, fontWeight: '800', color: Colors.white },
  editDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.blue,
    borderWidth: 2,
    borderColor: HEADER_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroName: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  heroEmail: { fontSize: 13, color: 'rgba(255,255,255,0.5)', marginBottom: 24 },

  // Glass stats card
  statsCard: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    paddingVertical: 16,
    paddingHorizontal: 20,
    width: '100%',
    justifyContent: 'space-around',
  },
  statItem: { alignItems: 'center', gap: 4 },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.12)' },
  statVal: { fontSize: 22, fontWeight: '800', color: Colors.white },
  statLabel: {
    fontSize: 10,
    color: 'rgba(255,255,255,0.5)',
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },

  // ── Body ──────────────────────────────────────────────────────
  body: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.xxl },
  section: { marginBottom: Spacing.xxl },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: Spacing.sm,
  },
  sectionViewAll: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.blue,
  },

  rebookCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  rebookIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rebookService: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2 },
  rebookShop: { fontSize: 13, color: Colors.textMuted },
  rebookBarber: { fontSize: 12, color: Colors.blue, fontWeight: '600', marginTop: 1 },
  rebookArrow: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  menuCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 15,
  },
  navIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIconWrapDanger: { backgroundColor: '#FEF2F2' },
  navLabel: { fontSize: 15, fontWeight: '500', color: Colors.textPrimary },
  navLabelDanger: { color: Colors.error },
  navSub: { fontSize: 12, color: Colors.textMuted, marginTop: 1 },
  separator: {
    height: 1,
    backgroundColor: Colors.borderSubtle,
    marginLeft: Spacing.lg + 34 + 13,
  },

  version: { fontSize: 12, color: Colors.textMuted, textAlign: 'center' },

  // Booking rows
  bookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 13,
  },
  bookingIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookingIconPast:      { backgroundColor: Colors.successBg },
  bookingIconUpcoming:  { backgroundColor: Colors.blueSoft },
  bookingIconCancelled: { backgroundColor: '#FEF2F2' },
  bookingService: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  bookingMeta: { fontSize: 12, color: Colors.textMuted, marginTop: 1 },

  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B40',
  },
  rateBtnText: { fontSize: 12, fontWeight: '700', color: '#D97706' },

  reviewedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface1,
  },
  reviewedText: { fontSize: 11, fontWeight: '600', color: Colors.textMuted },

  upcomingBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: Colors.blueSoft,
  },
  upcomingText: { fontSize: 11, fontWeight: '700', color: Colors.blue },

  cancelledBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: Colors.error + '30',
  },
  cancelledText: { fontSize: 11, fontWeight: '700', color: Colors.error },
})
