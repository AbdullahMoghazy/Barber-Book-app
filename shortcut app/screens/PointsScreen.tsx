import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useBooking } from '../context/BookingContext'
import type { Booking } from '../context/BookingContext'
import { Colors, Radius, Spacing } from '../theme'
import { auth, dbQuery, rpc } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'

// ─── Constants ────────────────────────────────────────────────────────────────
const TOTAL_FOR_REWARD = 5
const POINTS_PER_BOOKING = 1
const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')

// ─── Rewards ──────────────────────────────────────────────────────────────────
const REWARDS = [
  { id: '1', title: 'Free Haircut', points: 5, icon: 'cut', description: 'Redeem for one free haircut at any partner shop.', color: Colors.blue, prefix: 'CUT', discountValue: 100, discountType: 'percentage' as const },
  { id: '2', title: 'Priority Queue', points: 2, icon: 'flash', description: 'Skip the queue and get priority booking.', color: Colors.success, prefix: 'VIP', discountValue: 10, discountType: 'fixed' as const },
  { id: '3', title: '20% Off', points: 3, icon: 'pricetag', description: 'Get 20% off your next appointment.', color: '#9333EA', prefix: 'SAVE', discountValue: 20, discountType: 'percentage' as const },
]

// ─── Tier system ──────────────────────────────────────────────────────────────
function getTier(pts: number, tierLabel: (k: 'tierPlatinum' | 'tierGold' | 'tierSilver' | 'tierMember') => string) {
  if (pts >= 10) return { label: tierLabel('tierPlatinum'), color: '#E8D5B7', icon: 'diamond-outline' as const }
  if (pts >= 5)  return { label: tierLabel('tierGold'),     color: '#F59E0B', icon: 'star'           as const }
  if (pts >= 3)  return { label: tierLabel('tierSilver'),   color: '#9CA3AF', icon: 'star-half'      as const }
  return              { label: tierLabel('tierMember'),   color: 'rgba(255,255,255,0.55)', icon: 'person-outline' as const }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function formatExpiry(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ─── Types ────────────────────────────────────────────────────────────────────
interface RedeemedCode {
  id: string
  code: string
  reward_title: string
  reward_points: number
  status: 'active' | 'used' | 'expired'
  created_at: string
  expires_at: string
}

// ─── PromoCodeCard ────────────────────────────────────────────────────────────
function PromoCodeCard({ item, onCopy }: { item: RedeemedCode; onCopy: (c: string) => void }) {
  const { t } = useI18n()
  const isExpired = item.status === 'expired' || new Date(item.expires_at) < new Date()
  const isUsed = item.status === 'used'
  const statusColor = isUsed ? Colors.textMuted : isExpired ? Colors.error : Colors.success
  const statusLabel = isUsed ? t('statusUsed') : isExpired ? t('statusExpired') : t('activeCode')
  return (
    <View style={[styles.codeCard, (isExpired || isUsed) && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 }}>
          <Text style={[styles.codeText, (isExpired || isUsed) && { color: Colors.textMuted }]}>{item.code}</Text>
          {!isExpired && !isUsed && (
            <TouchableOpacity onPress={() => onCopy(item.code)} style={styles.copyBtn} activeOpacity={0.7}>
              <Ionicons name="copy-outline" size={14} color={Colors.blue} />
            </TouchableOpacity>
          )}
        </View>
        <Text style={{ fontSize: 12, color: Colors.textSecondary, marginBottom: 2 }}>{item.reward_title}</Text>
        <Text style={{ fontSize: 11, color: Colors.textMuted }}>{isUsed ? t('codeRedeemed') : t('codeExpires', { date: formatExpiry(item.expires_at) })}</Text>
      </View>
      <View style={[styles.codeBadge, { backgroundColor: statusColor + '18' }]}>
        <Text style={[styles.codeBadgeText, { color: statusColor }]}>{statusLabel}</Text>
      </View>
    </View>
  )
}

// ─── PointsHero ───────────────────────────────────────────────────────────────
interface HeroProps {
  availablePoints: number
  points: number
  progress: number
  remaining: number
  insetTop: number
  hydrated: boolean
}

function PointsHero({ availablePoints, points, progress, remaining, insetTop, hydrated }: HeroProps) {
  const { t } = useI18n()
  const fadeAnim    = useRef(new Animated.Value(0)).current
  const slideAnim   = useRef(new Animated.Value(-28)).current
  const progressAnim = useRef(new Animated.Value(0)).current
  const countAnim   = useRef(new Animated.Value(0)).current
  const [displayCount, setDisplayCount] = useState(0)
  const prevPtsRef = useRef(0)

  // Entrance – runs once
  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1, duration: 520,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0, friction: 9, tension: 55,
        useNativeDriver: true,
      }),
    ]).start()
  }, [])

  // Counter + progress re-animate whenever points change
  useEffect(() => {
    const from = prevPtsRef.current
    prevPtsRef.current = availablePoints

    const listenerId = countAnim.addListener(({ value }) => setDisplayCount(Math.round(value)))
    countAnim.setValue(from)
    Animated.timing(countAnim, {
      toValue: availablePoints,
      duration: 950,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(() => {
      countAnim.removeListener(listenerId)
      setDisplayCount(availablePoints)
    })

    Animated.timing(progressAnim, {
      toValue: progress,
      duration: 1150,
      delay: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start()

    return () => countAnim.removeListener(listenerId)
  }, [availablePoints])

  const tier = getTier(points, t)

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  })

  return (
    <Animated.View
      style={[
        styles.hero,
        { paddingTop: insetTop + 18 },
        { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
      ]}
    >
      {/* Decorative background orbs */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={SW} height={420}>
          {/* top-right large orb */}
          <Circle cx={SW + 28} cy={-24} r={200} fill="rgba(255,255,255,0.034)" />
          {/* bottom-left orb */}
          <Circle cx={-36} cy={400} r={175} fill="rgba(255,255,255,0.028)" />
          {/* centre blue-glow pulse */}
          <Circle cx={SW * 0.5} cy={170} r={280} fill="rgba(59,130,246,0.072)" />
          {/* small accent top-left */}
          <Circle cx={40} cy={60} r={55} fill="rgba(255,255,255,0.022)" />
        </Svg>
      </View>

      {/* ── Top row: title + tier badge ── */}
      <View style={styles.heroTopRow}>
        <View>
          <Text style={styles.heroEyebrow}>SHORTCUT</Text>
          <Text style={styles.heroTitle}>{t('rewardsTitle')}</Text>
        </View>
        <View style={[styles.tierBadge, { borderColor: tier.color + '55' }]}>
          <Ionicons name={tier.icon} size={11} color={tier.color} />
          <Text style={[styles.tierText, { color: tier.color }]}>{tier.label}</Text>
        </View>
      </View>

      {/* ── Points card ── */}
      <View style={styles.pointsCard}>
        {/* Soft glow centered at top of card */}
        <View style={styles.cardGlowWrap} pointerEvents="none">
          <View style={styles.cardGlow} />
        </View>

        <Text style={styles.cardEyebrow}>{t('availableBalance')}</Text>

        <View style={styles.pointsValueRow}>
          <Text style={styles.pointsNumber}>{hydrated ? displayCount : '—'}</Text>
          <Text style={styles.pointsUnit}>{availablePoints === 1 ? 'pt' : 'pts'}</Text>
        </View>

        {points !== availablePoints && (
          <Text style={styles.pointsEarned}>{t('totalEarned', { n: String(points) })}</Text>
        )}

        <View style={styles.cardDivider} />

        {/* Progress */}
        <View>
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
            {[1, 2, 3, 4].map((s) => (
              <View
                key={s}
                style={[styles.stepMark, { left: `${(s / TOTAL_FOR_REWARD) * 100}%` as any }]}
              />
            ))}
          </View>
          <View style={styles.progressMeta}>
            <Text style={styles.progressMetaLeft}>{points} / {TOTAL_FOR_REWARD} pts</Text>
            <Text style={styles.progressMetaRight}>
              {remaining === 0 ? t('rewardReady') : t('moreToGo', { n: String(remaining) })}
            </Text>
          </View>
        </View>
      </View>
    </Animated.View>
  )
}

// ─── Main screen ──────────────────────────────────────────────────────────────
export default function PointsScreen() {
  const insets = useSafeAreaInsets()
  const { bookings, hydrated } = useBooking()
  const { user, isSignedIn } = useAuth()
  const { t } = useI18n()
  const [redeemedCodes, setRedeemedCodes] = useState<RedeemedCode[]>([])
  const [loadingCodes, setLoadingCodes] = useState(false)
  const [redeemingId, setRedeemingId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  // Only count paid bookings — pending/failed payments do not earn points.
  // Free bookings have paymentStatus = 'paid', so they count correctly.
  const points = bookings.filter((b: Booking) =>
    b.status !== 'cancelled' && b.paymentStatus === 'paid'
  ).length * POINTS_PER_BOOKING
  const progress = Math.min(points / TOTAL_FOR_REWARD, 1)
  const remaining = Math.max(0, TOTAL_FOR_REWARD - points)
  const spentPoints = redeemedCodes.reduce((acc, c) => {
    const r = REWARDS.find((r) => r.title === c.reward_title)
    return acc + (r?.points ?? 0)
  }, 0)
  const availablePoints = Math.max(0, points - spentPoints)

  const loadCodes = useCallback(async () => {
    if (!isSignedIn || !user) return
    setLoadingCodes(true)
    try {
      const session = await auth.getSession()
      if (!session) return
      const { data, error } = await dbQuery<RedeemedCode>(
        'promo_codes',
        {
          user_id: `eq.${user.id}`,
          select: 'id,code,reward_title,reward_points,status,created_at,expires_at',
          order: 'created_at.desc',
        },
        session.access_token,
      )
      if (error) throw new Error(error.message)
      if (data) {
        const now = new Date()
        setRedeemedCodes(data.map((c) =>
          c.status === 'active' && c.expires_at && new Date(c.expires_at) < now
            ? { ...c, status: 'expired' as const }
            : c
        ))
      }
    } catch (err) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[PointsScreen] loadCodes failed:', err)
      // Don't leave spinner stuck — redeemedCodes stays as-is (empty or last successful load)
    } finally {
      setLoadingCodes(false)
    }
  }, [user, isSignedIn])

  useEffect(() => { loadCodes() }, [loadCodes])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await loadCodes()
    setRefreshing(false)
  }, [loadCodes])

  const rewardDisplay = useMemo<Record<string, { title: string; desc: string }>>(() => ({
    '1': { title: t('rewardFreeHaircut'), desc: t('rewardFreeHaircutDesc') },
    '2': { title: t('rewardPriorityQueue'), desc: t('rewardPriorityQueueDesc') },
    '3': { title: t('rewardTwentyOff'), desc: t('rewardTwentyOffDesc') },
  }), [t])

  const handleRedeem = useCallback(async (reward: typeof REWARDS[0]) => {
    if (!isSignedIn) {
      Alert.alert(t('signInRequired'), t('signInRequiredMsg'))
      return
    }
    if (availablePoints < reward.points) {
      Alert.alert(t('notEnoughPoints'), t('youNeedPtsHave', { need: String(reward.points), have: String(availablePoints) }))
      return
    }
    const existing = redeemedCodes.find((c) => c.reward_title === reward.title && c.status === 'active')
    if (existing) {
      Alert.alert(t('alreadyActiveCode'), t('youHaveActiveCode', { code: existing.code }), [
        { text: t('ok'), style: 'cancel' },
        { text: t('copy'), onPress: () => { Clipboard.setStringAsync(existing.code); Alert.alert(t('copied'), existing.code) } },
      ])
      return
    }
    const display = rewardDisplay[reward.id] ?? { title: reward.title, desc: '' }
    Alert.alert(
      t('redeemTitle', { title: display.title }),
      t('usesPtsMonth', { n: String(reward.points) }),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('redeemBtn'),
          onPress: async () => {
            setRedeemingId(reward.id)
            try {
              const session = await auth.getSession()
              if (!session) throw new Error('Session expired. Please sign in again.')

              // Server-side redemption: code generation, points validation, and
              // discount values are all controlled by the server (redeem_reward RPC).
              // The client never generates promo codes or controls reward values.
              const { data, error } = await rpc<{
                ok: boolean
                code?: string
                expires_at?: string
                error?: string
              }>('redeem_reward', { p_reward_id: reward.id }, session.access_token)

              if (error || !data?.ok) {
                throw new Error(data?.error ?? error?.message ?? 'Could not redeem reward.')
              }

              // Refresh codes from DB to get the complete row with server-assigned id
              try { await loadCodes() } catch { /* non-fatal */ } finally { setRedeemingId(null) }

              Alert.alert(t('codeGeneratedTitle'), t('codeGeneratedBody', { code: data.code!, date: formatExpiry(data.expires_at!) }), [
                { text: t('copyCode'), onPress: () => Clipboard.setStringAsync(data.code!) },
                { text: t('done'), style: 'cancel' },
              ])
            } catch (e: any) {
              Alert.alert(t('redemptionFailed'), e.message || t('retry'))
              setRedeemingId(null)
            }
          },
        },
      ],
    )
  }, [availablePoints, isSignedIn, user, redeemedCodes, loadCodes, t, rewardDisplay])

  const handleCopyCode = useCallback((code: string) => {
    Clipboard.setStringAsync(code)
    Alert.alert(t('copied'), t('copiedToClipboard', { code }))
  }, [t])

  return (
    <View style={styles.root}>
      <PointsHero
        availablePoints={availablePoints}
        points={points}
        progress={progress}
        remaining={remaining}
        insetTop={insets.top}
        hydrated={hydrated}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.blue} colors={[Colors.blue]} />}
      >
      <View style={styles.body}>

        {/* How it works */}
        <View style={styles.howCard}>
          <Text style={styles.howTitle}>{t('howItWorks')}</Text>
          <View style={styles.howSteps}>
            {[
              { icon: 'calendar-outline', text: t('howStep1'), num: '1' },
              { icon: 'star-outline',     text: t('howStep2'), num: '2' },
              { icon: 'gift-outline',     text: t('howStep3'), num: '3' },
            ].map((step) => (
              <View key={step.num} style={styles.howStep}>
                <View style={styles.howStepNum}><Text style={styles.howStepNumText}>{step.num}</Text></View>
                <View style={styles.howIconWrap}><Ionicons name={step.icon as any} size={16} color={Colors.blue} /></View>
                <Text style={styles.howText}>{step.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Rewards */}
        <Text style={styles.sectionLabel}>{t('availableRewards')}</Text>
        {REWARDS.map((reward) => {
          const canRedeem = availablePoints >= reward.points
          const shortage = reward.points - availablePoints
          const isRedeeming = redeemingId === reward.id
          const hasActive = redeemedCodes.some((c) => c.reward_title === reward.title && c.status === 'active')
          return (
            <View key={reward.id} style={[styles.rewardCard, canRedeem && styles.rewardCardActive]}>
              <View style={[styles.rewardIcon, { backgroundColor: reward.color + '15' }]}>
                <Ionicons name={reward.icon as any} size={22} color={canRedeem ? reward.color : Colors.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rewardTitle}>{(rewardDisplay[reward.id] ?? { title: reward.title }).title}</Text>
                <Text style={styles.rewardDesc}>{(rewardDisplay[reward.id] ?? { desc: reward.description }).desc}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="star" size={11} color={Colors.warning} />
                  <Text style={styles.rewardPointsText}>{reward.points} pts</Text>
                  {hasActive && (
                    <View style={{ backgroundColor: Colors.successBg, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 }}>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: Colors.success }}>{t('activeCode')}</Text>
                    </View>
                  )}
                </View>
              </View>
              <TouchableOpacity
                style={[styles.redeemBtn, canRedeem ? { backgroundColor: reward.color } : styles.redeemBtnLocked, isRedeeming && { opacity: 0.7 }]}
                activeOpacity={0.82}
                onPress={() => handleRedeem(reward)}
                disabled={isRedeeming}
              >
                {isRedeeming ? <ActivityIndicator size="small" color={Colors.white} /> :
                  canRedeem ? <Text style={styles.redeemText}>{t('redeemBtn')}</Text> : (
                    <View style={{ alignItems: 'center' }}>
                      <Ionicons name="lock-closed" size={12} color={Colors.textMuted} />
                      <Text style={styles.redeemLockedText}>{t('moreNeeded', { n: String(shortage) })}</Text>
                    </View>
                  )}
              </TouchableOpacity>
            </View>
          )
        })}

        {/* Promo codes history */}
        {isSignedIn && (
          <>
            <Text style={[styles.sectionLabel, { marginTop: Spacing.xxl }]}>{t('yourPromoCodes')}</Text>
            {loadingCodes ? (
              <View style={{ padding: Spacing.xxl, alignItems: 'center' }}><ActivityIndicator size="small" color={Colors.blue} /></View>
            ) : redeemedCodes.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="ticket-outline" size={36} color={Colors.textMuted} />
                <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.textSecondary }}>{t('noCodesYet')}</Text>
                <Text style={{ fontSize: 13, color: Colors.textMuted, textAlign: 'center' }}>{t('redeemFirstCodeHint')}</Text>
              </View>
            ) : (
              redeemedCodes.map((item) => <PromoCodeCard key={item.id} item={item} onCopy={handleCopyCode} />)
            )}
          </>
        )}

        {!isSignedIn && (
          <View style={styles.signInBanner}>
            <Ionicons name="person-circle-outline" size={28} color={Colors.blue} />
            <Text style={{ flex: 1, fontSize: 13, color: Colors.blue, fontWeight: '500', lineHeight: 18 }}>
              {t('signInToRedeem')}
            </Text>
          </View>
        )}
      </View>
      </ScrollView>
    </View>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Hero ──────────────────────────────────────────────────────────────────
  hero: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: 20,
    paddingBottom: 30,
    overflow: 'hidden',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  heroEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.8,
    color: 'rgba(255,255,255,0.32)',
    marginBottom: 3,
  },
  heroTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.5,
  },
  tierBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
    marginBottom: 4,
  },
  tierText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },

  // ── Points card ───────────────────────────────────────────────────────────
  pointsCard: {
    backgroundColor: 'rgba(255,255,255,0.075)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    padding: 20,
    overflow: 'hidden',
  },
  cardGlowWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  cardGlow: {
    width: 200,
    height: 120,
    borderRadius: 100,
    marginTop: -72,
    backgroundColor: 'rgba(96,165,250,0.22)',
  },
  cardEyebrow: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 2.8,
    color: 'rgba(255,255,255,0.38)',
    marginBottom: 6,
  },
  pointsValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  pointsNumber: {
    fontSize: 70,
    fontWeight: '900',
    color: Colors.white,
    letterSpacing: -3,
    lineHeight: 76,
  },
  pointsUnit: {
    fontSize: 22,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.42)',
    paddingBottom: 8,
  },
  pointsEarned: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.32)',
    marginTop: 3,
  },
  cardDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.09)',
    marginVertical: 16,
  },

  // ── Progress ──────────────────────────────────────────────────────────────
  progressTrack: {
    height: 7,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.white,
    borderRadius: 999,
  },
  stepMark: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: 'rgba(12,26,62,0.45)',
    transform: [{ translateX: -0.75 }],
  },
  progressMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressMetaLeft: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    fontWeight: '600',
  },
  progressMetaRight: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    fontWeight: '600',
  },

  // ── Body ──────────────────────────────────────────────────────────────────
  body: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.xxl },

  howCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    marginBottom: Spacing.xxl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  howTitle: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginBottom: 16 },
  howSteps: { gap: 14 },
  howStep: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  howStepNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: Colors.blue, alignItems: 'center', justifyContent: 'center' },
  howStepNumText: { fontSize: 11, fontWeight: '800', color: Colors.white },
  howIconWrap: { width: 32, height: 32, borderRadius: 8, backgroundColor: Colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  howText: { flex: 1, fontSize: 13, color: Colors.textSecondary, lineHeight: 18 },

  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: Spacing.md,
  },

  rewardCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    marginBottom: Spacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  rewardCardActive: { borderColor: Colors.blue + '30' },
  rewardIcon: { width: 48, height: 48, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  rewardTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2 },
  rewardDesc: { fontSize: 12, color: Colors.textSecondary, lineHeight: 17, marginBottom: 5 },
  rewardPointsText: { fontSize: 12, fontWeight: '600', color: Colors.warning },

  redeemBtn: {
    borderRadius: Radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minWidth: 70,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
  },
  redeemBtnLocked: { backgroundColor: Colors.surface2 },
  redeemText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  redeemLockedText: { fontSize: 10, fontWeight: '600', color: Colors.textMuted, marginTop: 2 },

  codeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    marginBottom: Spacing.sm,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  codeText: { fontSize: 16, fontWeight: '800', color: Colors.textPrimary, letterSpacing: 1.5 },
  copyBtn: { width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  codeBadge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  codeBadgeText: { fontSize: 11, fontWeight: '700' },

  emptyState: {
    padding: Spacing.xxxl,
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  signInBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.blueSoft,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    marginTop: Spacing.xl,
    borderWidth: 1,
    borderColor: Colors.blue + '30',
  },
})
