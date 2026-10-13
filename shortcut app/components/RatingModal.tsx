import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Animated, Dimensions, Easing, Modal, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Svg, { Defs, LinearGradient as SvgGradient, Stop, Rect, Circle, Path } from 'react-native-svg'
import { auth, rpc } from '../lib/supabase'
import { Colors, Radius, Spacing } from '../theme'
import type { Booking } from '../context/BookingContext'
import { useAuth } from '../context/AuthContext'
import { reviewedIdsKey, reviewsKey } from '../lib/localDataKeys'

const { width: SW, height: SH } = Dimensions.get('window')

const RATING_LABELS: Record<number, { label: string; color: string }> = {
  1: { label: 'Poor',      color: '#EF4444' },
  2: { label: 'Fair',      color: '#F97316' },
  3: { label: 'Good',      color: '#EAB308' },
  4: { label: 'Great',     color: '#22C55E' },
  5: { label: 'Excellent', color: '#3B82F6' },
}

const QUICK_CHIPS = [
  'Great haircut', 'Beard styling', 'Clean shop',
  'Professional', 'Friendly', 'On time',
]

type Step = 'intro' | 'rate' | 'done'

interface Props {
  booking: Booking
  onDismiss: () => void
  onSubmitted: () => void
}

export default function RatingModal({ booking, onDismiss, onSubmitted }: Props) {
  const { user } = useAuth()
  const insets = useSafeAreaInsets()
  const [step, setStep] = useState<Step>('intro')
  const [rating, setRating]     = useState(0)
  const [chips, setChips]       = useState<string[]>([])
  const [comment, setComment]   = useState('')
  const [loading, setLoading]   = useState(false)
  const submittedRef = useRef(false)

  // Animations
  const backdropAnim  = useRef(new Animated.Value(0)).current
  const sheetAnim     = useRef(new Animated.Value(SH)).current
  const stepAnim      = useRef(new Animated.Value(0)).current
  const starAnims     = useRef([1, 2, 3, 4, 5].map(() => new Animated.Value(1))).current
  const checkAnim     = useRef(new Animated.Value(0)).current
  const pointsAnim    = useRef(new Animated.Value(0)).current
  const confettiAnim  = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(backdropAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.spring(sheetAnim, {
        toValue: 0, useNativeDriver: true,
        damping: 24, stiffness: 260, mass: 1,
      } as any),
    ]).start()
  }, [])

  const animateStep = useCallback((next: Step) => {
    Animated.timing(stepAnim, {
      toValue: -20, duration: 180,
      easing: Easing.bezier(0.4, 0, 1, 1),
      useNativeDriver: true,
    }).start(() => {
      setStep(next)
      stepAnim.setValue(20)
      Animated.spring(stepAnim, {
        toValue: 0, useNativeDriver: true,
        damping: 22, stiffness: 280,
      } as any).start()
    })

    if (next === 'done') {
      setTimeout(() => {
        Animated.stagger(120, [
          Animated.spring(checkAnim, { toValue: 1, useNativeDriver: true, damping: 14, stiffness: 200 } as any),
          Animated.spring(pointsAnim, { toValue: 1, useNativeDriver: true, damping: 18, stiffness: 240 } as any),
          Animated.timing(confettiAnim, { toValue: 1, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        ]).start()
      }, 100)
    }
  }, [])

  const handleStarPress = (star: number) => {
    setRating(star)
    starAnims.forEach((anim, i) => {
      if (i < star) {
        Animated.sequence([
          Animated.timing(anim, {
            toValue: 1.4, duration: 100, delay: i * 40,
            easing: Easing.out(Easing.quad), useNativeDriver: true,
          }),
          Animated.spring(anim, {
            toValue: 1, friction: 5, tension: 300, useNativeDriver: true,
          }),
        ]).start()
      } else {
        Animated.timing(anim, { toValue: 1, duration: 80, useNativeDriver: true }).start()
      }
    })
  }

  const toggleChip = (chip: string) => {
    setChips(prev =>
      prev.includes(chip) ? prev.filter(c => c !== chip) : [...prev, chip],
    )
  }

  const handleSubmit = async () => {
    if (rating === 0 || submittedRef.current) return
    submittedRef.current = true
    setLoading(true)

    const fullComment = [
      chips.join(', '),
      comment.trim(),
    ].filter(Boolean).join('. ')

    // Save locally
    try {
      const raw = await AsyncStorage.getItem(reviewsKey(user?.id))
      const reviews: any[] = raw ? JSON.parse(raw) : []
      reviews.unshift({
        bookingId: booking.id,
        rating,
        comment: fullComment,
        shopName: booking.shopName,
        barberName: booking.barberName,
        serviceLabel: booking.serviceLabel,
        createdAt: new Date().toISOString(),
      })
      await AsyncStorage.setItem(reviewsKey(user?.id), JSON.stringify(reviews))

      const idRaw = await AsyncStorage.getItem(reviewedIdsKey(user?.id))
      const reviewed: string[] = idRaw ? JSON.parse(idRaw) : []
      if (!reviewed.includes(booking.id)) reviewed.push(booking.id)
      await AsyncStorage.setItem(reviewedIdsKey(user?.id), JSON.stringify(reviewed))
    } catch { /* non-fatal */ }

    // Persist to Supabase
    try {
      const session = await auth.getSession()
      if (session) {
        await rpc('submit_review', {
          p_booking_id:    booking.id.startsWith('local-') ? null : booking.id,
          p_shop_id:       booking.shopId ?? null,
          p_shop_name:     booking.shopName ?? null,
          p_barber_name:   booking.barberName ?? null,
          p_service_label: booking.serviceLabel ?? null,
          p_rating:        rating,
          p_comment:       fullComment || null,
        }, session.access_token)
      }
    } catch { /* non-fatal */ }

    setLoading(false)
    animateStep('done')
  }

  const handleClose = () => {
    Animated.parallel([
      Animated.timing(backdropAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
      Animated.timing(sheetAnim, { toValue: SH, duration: 260, easing: Easing.bezier(0.4, 0, 1, 1), useNativeDriver: true }),
    ]).start(() => {
      if (step === 'done') onSubmitted()
      else onDismiss()
    })
  }

  const ratingInfo = rating > 0 ? RATING_LABELS[rating] : null

  return (
    <Modal transparent animationType="none" statusBarTranslucent>
      {/* Backdrop */}
      <Animated.View
        style={[styles.backdrop, { opacity: backdropAnim }]}
        pointerEvents="none"
      />

      {/* Sheet */}
      <Animated.View
        style={[
          styles.sheet,
          { paddingBottom: insets.bottom + 20, transform: [{ translateY: sheetAnim }] },
        ]}
      >
        {/* Handle */}
        <View style={styles.handle} />

        {/* Progress bar (only on rate step) */}
        {step === 'rate' ? (
          <View style={styles.progressRow}>
            {(['intro', 'rate'] as Step[]).map((s, i) => (
              <View
                key={s}
                style={[
                  styles.progressBar,
                  { backgroundColor: i <= (['intro', 'rate'].indexOf(step)) ? Colors.blue : Colors.border },
                ]}
              />
            ))}
          </View>
        ) : null}

        <Animated.View
          style={[
            styles.stepWrap,
            { opacity: stepAnim.interpolate({ inputRange: [-20, 0, 20], outputRange: [0, 1, 0] }),
              transform: [{ translateY: stepAnim }] },
          ]}
        >
          {/* ── STEP: INTRO ─────────────────────────────────── */}
          {step === 'intro' && (
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              {/* Completed badge */}
              <View style={styles.completedBadge}>
                <Ionicons name="checkmark-circle" size={28} color={Colors.blue} />
                <Text style={styles.completedText}>Completed</Text>
              </View>

              <Text style={styles.introTitle}>How was your experience?</Text>
              <Text style={styles.introSub}>
                Your feedback helps barbers improve and helps others choose the best.
              </Text>

              {/* Shop card */}
              <View style={styles.shopCard}>
                <View style={styles.shopAvatar}>
                  <Text style={styles.shopAvatarText}>
                    {booking.shopName?.[0]?.toUpperCase() ?? '?'}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.shopCardName}>{booking.shopName}</Text>
                  {booking.barberName ? (
                    <Text style={styles.shopCardBarber}>with {booking.barberName}</Text>
                  ) : null}
                </View>
              </View>

              {/* Services */}
              {booking.serviceLabel ? (
                <View style={styles.servicesRow}>
                  {(booking.serviceLabels ?? [booking.serviceLabel]).map((s, i) => (
                    <View key={i} style={styles.serviceTag}>
                      <Ionicons name="cut-outline" size={11} color={Colors.blue} />
                      <Text style={styles.serviceTagText}>{s}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Booking details */}
              <View style={styles.bookingDetailsCard}>
                <Text style={styles.detailsLabel}>Booking details</Text>
                <View style={styles.detailRow}>
                  <Ionicons name="calendar-outline" size={14} color={Colors.textMuted} />
                  <Text style={styles.detailText}>{booking.dateKey}  ·  {booking.time}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Ionicons name="location-outline" size={14} color={Colors.textMuted} />
                  <Text style={styles.detailText}>{booking.shopName}</Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => animateStep('rate')}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Rate your experience</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.skipBtn} onPress={handleClose} activeOpacity={0.7}>
                <Text style={styles.skipText}>Skip</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          {/* ── STEP: RATE ──────────────────────────────────── */}
          {step === 'rate' && (
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              <Text style={styles.rateTitle}>Rate your experience</Text>
              <Text style={styles.rateSub}>Tap a star to rate</Text>

              {/* Stars */}
              <View style={styles.starsRow}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity
                    key={star}
                    onPress={() => handleStarPress(star)}
                    activeOpacity={0.8}
                    hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                  >
                    <Animated.View style={{ transform: [{ scale: starAnims[star - 1] }] }}>
                      <Ionicons
                        name={star <= rating ? 'star' : 'star-outline'}
                        size={52}
                        color={star <= rating ? '#3B82F6' : Colors.border}
                      />
                    </Animated.View>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Rating number + label */}
              {ratingInfo ? (
                <View style={styles.ratingDisplay}>
                  <Text style={styles.ratingNumber}>{rating}.0</Text>
                  <Text style={[styles.ratingLabel, { color: ratingInfo.color }]}>
                    {ratingInfo.label}
                  </Text>
                </View>
              ) : (
                <View style={styles.ratingDisplay} />
              )}

              {/* Quick chips */}
              <Text style={styles.chipsTitle}>What did you like?</Text>
              <View style={styles.chipsWrap}>
                {QUICK_CHIPS.map((chip) => {
                  const sel = chips.includes(chip)
                  return (
                    <TouchableOpacity
                      key={chip}
                      style={[styles.chip, sel && styles.chipSelected]}
                      onPress={() => toggleChip(chip)}
                      activeOpacity={0.78}
                    >
                      {sel ? (
                        <Ionicons name="checkmark" size={11} color={Colors.white} />
                      ) : null}
                      <Text style={[styles.chipText, sel && styles.chipTextSelected]}>
                        {chip}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* Free-text */}
              <Text style={styles.commentTitle}>Additional feedback (optional)</Text>
              <TextInput
                style={styles.commentInput}
                placeholder="Share your experience…"
                placeholderTextColor={Colors.textMuted}
                value={comment}
                onChangeText={setComment}
                multiline
                textAlignVertical="top"
                maxLength={500}
              />
              <Text style={styles.charCount}>{comment.length}/500</Text>

              <TouchableOpacity
                style={[styles.primaryBtn, rating === 0 && styles.primaryBtnDisabled]}
                onPress={handleSubmit}
                disabled={loading || rating === 0}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>
                  {loading ? 'Submitting…' : 'Submit Review'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.skipBtn} onPress={handleClose} activeOpacity={0.7}>
                <Text style={styles.skipText}>Skip</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          {/* ── STEP: DONE ──────────────────────────────────── */}
          {step === 'done' && (
            <View style={styles.doneWrap}>
              {/* Dark gradient background */}
              <Svg style={StyleSheet.absoluteFill} width={SW} height={SH} preserveAspectRatio="none">
                <Defs>
                  <SvgGradient id="doneBg" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0"   stopColor="#0A1835" stopOpacity="1" />
                    <Stop offset="1"   stopColor="#060F22" stopOpacity="1" />
                  </SvgGradient>
                </Defs>
                <Rect x="0" y="0" width={SW} height={SH} fill="url(#doneBg)" />
              </Svg>

              {/* Confetti dots */}
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  { opacity: confettiAnim },
                ]}
                pointerEvents="none"
              >
                <Svg width={SW} height={SH}>
                  {[...Array(18)].map((_, i) => (
                    <Circle
                      key={i}
                      cx={(SW * (i % 9)) / 8}
                      cy={Math.sin(i * 1.4) * 80 + 140 + (i > 8 ? 60 : 0)}
                      r={4 + (i % 3) * 2}
                      fill={['#3B82F6', '#34D399', '#FBBF24', '#F472B6', '#A78BFA'][i % 5]}
                      fillOpacity="0.7"
                    />
                  ))}
                </Svg>
              </Animated.View>

              {/* Check circle */}
              <Animated.View
                style={[
                  styles.checkCircle,
                  {
                    transform: [{ scale: checkAnim }],
                    opacity: checkAnim,
                  },
                ]}
              >
                <Ionicons name="checkmark" size={40} color="#fff" />
              </Animated.View>

              <Text style={styles.doneTitle}>Thank you!</Text>
              <Text style={styles.doneSub}>Your review has been submitted</Text>

              {/* Shop summary */}
              <View style={styles.doneShopCard}>
                <View style={styles.doneShopAvatar}>
                  <Text style={styles.doneShopAvatarText}>
                    {booking.shopName?.[0]?.toUpperCase() ?? '?'}
                  </Text>
                </View>
                <View>
                  <Text style={styles.doneShopName}>{booking.shopName}</Text>
                  <View style={styles.doneStarsRow}>
                    {[1, 2, 3, 4, 5].map(s => (
                      <Ionicons
                        key={s}
                        name={s <= rating ? 'star' : 'star-outline'}
                        size={14}
                        color="#FBBF24"
                      />
                    ))}
                    <Text style={styles.doneRatingText}>{rating}.0</Text>
                  </View>
                </View>
              </View>

              {/* Points earned */}
              <Animated.View
                style={[
                  styles.pointsCard,
                  { opacity: pointsAnim, transform: [{ translateY: pointsAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] },
                ]}
              >
                <View style={styles.pointsIconWrap}>
                  <Ionicons name="diamond" size={22} color={Colors.blue} />
                </View>
                <View>
                  <Text style={styles.pointsEarned}>You earned</Text>
                  <Text style={styles.pointsValue}>+1 Point</Text>
                  <Text style={styles.pointsHint}>Keep booking and reviewing to earn more.</Text>
                </View>
              </Animated.View>

              <TouchableOpacity style={styles.doneBtn} onPress={handleClose} activeOpacity={0.85}>
                <Text style={styles.doneBtnText}>Back to Home</Text>
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      </Animated.View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },

  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: SH * 0.92,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 20,
    overflow: 'hidden',
  },

  handle: {
    width: 38, height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 4,
  },

  progressRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 12,
  },
  progressBar: {
    flex: 1, height: 3, borderRadius: 2,
  },

  stepWrap: {
    paddingHorizontal: Spacing.xl,
    paddingTop: 8,
    paddingBottom: 0,
  },

  // ── Intro step ────────────────────────────────────────────────
  completedBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginBottom: 18,
  },
  completedText: {
    fontSize: 14, fontWeight: '700', color: Colors.blue,
  },
  introTitle: {
    fontSize: 26, fontWeight: '800', color: Colors.textPrimary,
    letterSpacing: -0.5, marginBottom: 8,
  },
  introSub: {
    fontSize: 14, color: Colors.textMuted, lineHeight: 21, marginBottom: 20,
  },
  shopCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
    marginBottom: 14,
  },
  shopAvatar: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  shopAvatarText: { fontSize: 22, fontWeight: '800', color: Colors.blue },
  shopCardName: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  shopCardBarber: { fontSize: 13, color: Colors.textMuted, marginTop: 2 },
  servicesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  serviceTag: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: Colors.blueSoft,
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: Radius.full,
  },
  serviceTagText: { fontSize: 12, fontWeight: '600', color: Colors.blue },
  bookingDetailsCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
    gap: 8, marginBottom: 24,
  },
  detailsLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted, marginBottom: 4 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailText: { fontSize: 13, color: Colors.textSecondary, fontWeight: '500' },

  // ── Rate step ─────────────────────────────────────────────────
  rateTitle: {
    fontSize: 24, fontWeight: '800', color: Colors.textPrimary,
    letterSpacing: -0.4, marginBottom: 4, textAlign: 'center',
  },
  rateSub: {
    fontSize: 13, color: Colors.textMuted, textAlign: 'center', marginBottom: 22,
  },
  starsRow: {
    flexDirection: 'row', justifyContent: 'center',
    gap: 8, marginBottom: 10,
  },
  ratingDisplay: {
    alignItems: 'center', marginBottom: 22, minHeight: 52,
  },
  ratingNumber: {
    fontSize: 36, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -1,
  },
  ratingLabel: {
    fontSize: 16, fontWeight: '700', letterSpacing: 0.2,
  },
  chipsTitle: {
    fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginBottom: 12,
  },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 13, paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1.5, borderColor: Colors.border,
    backgroundColor: Colors.surface0,
  },
  chipSelected: {
    backgroundColor: Colors.blue,
    borderColor: Colors.blue,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  chipTextSelected: { color: Colors.white },
  commentTitle: {
    fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginBottom: 10,
  },
  commentInput: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    borderWidth: 1.5, borderColor: Colors.border,
    padding: Spacing.md,
    fontSize: 14, color: Colors.textPrimary,
    minHeight: 90, lineHeight: 21,
  },
  charCount: { fontSize: 11, color: Colors.textMuted, alignSelf: 'flex-end', marginTop: 4, marginBottom: 20 },

  // ── Done step ─────────────────────────────────────────────────
  doneWrap: {
    alignItems: 'center',
    paddingTop: 32,
    minHeight: SH * 0.72,
    paddingBottom: 20,
    overflow: 'hidden',
    borderRadius: 20,
    marginHorizontal: -Spacing.xl,
    paddingHorizontal: Spacing.xl,
  },
  checkCircle: {
    width: 88, height: 88, borderRadius: 44,
    backgroundColor: Colors.blue,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 20,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 12,
  },
  doneTitle: {
    fontSize: 30, fontWeight: '800', color: '#FFFFFF',
    letterSpacing: -0.5, marginBottom: 8, textAlign: 'center',
  },
  doneSub: {
    fontSize: 14, color: 'rgba(255,255,255,0.5)', marginBottom: 28, textAlign: 'center',
  },
  doneShopCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: Radius.xl,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
    padding: Spacing.md,
    width: '100%',
    marginBottom: 16,
  },
  doneShopAvatar: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: 'rgba(59,130,246,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  doneShopAvatarText: { fontSize: 20, fontWeight: '800', color: Colors.blue },
  doneShopName: { fontSize: 16, fontWeight: '700', color: '#FFFFFF', marginBottom: 4 },
  doneStarsRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  doneRatingText: { fontSize: 13, fontWeight: '700', color: '#FBBF24', marginLeft: 4 },
  pointsCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: 'rgba(59,130,246,0.15)',
    borderRadius: Radius.xl,
    borderWidth: 1, borderColor: 'rgba(59,130,246,0.3)',
    padding: Spacing.md,
    width: '100%',
    marginBottom: 28,
  },
  pointsIconWrap: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: 'rgba(59,130,246,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  pointsEarned: { fontSize: 12, color: 'rgba(255,255,255,0.55)', fontWeight: '600' },
  pointsValue: { fontSize: 20, fontWeight: '800', color: Colors.blue, letterSpacing: -0.3 },
  pointsHint: { fontSize: 11, color: 'rgba(255,255,255,0.4)', marginTop: 2 },
  doneBtn: {
    width: '100%',
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
  },
  doneBtnText: { fontSize: 16, fontWeight: '800', color: Colors.white },

  // ── Shared ────────────────────────────────────────────────────
  primaryBtn: {
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 14,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5,
  },
  primaryBtnDisabled: {
    backgroundColor: Colors.surface2,
    shadowOpacity: 0,
  },
  primaryBtnText: { fontSize: 16, fontWeight: '800', color: Colors.white, letterSpacing: 0.2 },
  skipBtn: { alignItems: 'center', paddingVertical: 12, marginBottom: 8 },
  skipText: { fontSize: 14, color: Colors.textMuted, fontWeight: '600' },
})
