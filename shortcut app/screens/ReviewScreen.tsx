import React, { useRef, useState } from 'react'
import NetInfo from '@react-native-community/netinfo'
import {
  Animated,
  Easing,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { auth, rpc } from '../lib/supabase'
import { Colors, Spacing, Radius } from '../theme'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import { reviewedIdsKey, reviewsKey } from '../lib/localDataKeys'
const HEADER_BG       = '#0C1A3E'

export default function ReviewScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Review'>>()
  const route      = useRoute<RouteProp<RootStackParamList, 'Review'>>()
  const insets     = useSafeAreaInsets()
  const { user }   = useAuth()
  const { t }      = useI18n()

  const { bookingId, shopId, shopName, barberName, serviceLabel } = route.params ?? {}

  // step: 'form' → shop review, 'barber' → barber rating, 'done' → success
  const [step,          setStep]          = useState<'form' | 'barber' | 'done'>('form')
  const [rating,        setRating]        = useState(0)
  const [comment,       setComment]       = useState('')
  const [loading,       setLoading]       = useState(false)
  const [barberRating,  setBarberRating]  = useState(0)
  const [barberLoading, setBarberLoading] = useState(false)
  const submittedRef = useRef(false)
  const starAnims       = useRef([1, 2, 3, 4, 5].map(() => new Animated.Value(1))).current
  const barberStarAnims = useRef([1, 2, 3, 4, 5].map(() => new Animated.Value(1))).current

  const handleStarPress = (star: number) => {
    setRating(star)
    starAnims.forEach((anim, i) => {
      if (i < star) {
        Animated.sequence([
          Animated.timing(anim, { toValue: 1.3, duration: 120, delay: i * 30, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(anim, { toValue: 1, friction: 5, tension: 300, useNativeDriver: true }),
        ]).start()
      }
    })
  }

  const handleBarberStarPress = (star: number) => {
    setBarberRating(star)
    barberStarAnims.forEach((anim, i) => {
      if (i < star) {
        Animated.sequence([
          Animated.timing(anim, { toValue: 1.3, duration: 120, delay: i * 30, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(anim, { toValue: 1, friction: 5, tension: 300, useNativeDriver: true }),
        ]).start()
      }
    })
  }

  const handleBarberSubmit = async () => {
    setBarberLoading(true)
    try {
      if (barberRating > 0) {
        const session = await auth.getSession()
        if (session) {
          await rpc('submit_barber_review', {
            p_booking_id:  bookingId && !String(bookingId).startsWith('local-') ? bookingId : null,
            p_shop_id:     shopId ?? null,
            p_barber_name: barberName ?? null,
            p_rating:      barberRating,
          }).catch(() => {})
        }
      }
    } catch { /* non-fatal */ }
    finally { setBarberLoading(false) }
    setStep('done')
  }

  const RATING_LABELS = ['', t('ratingPoor'), t('ratingFair'), t('ratingGood'), t('ratingGreat'), t('ratingExcellent')]

  const handleSubmit = async () => {
    if (rating === 0) {
      Alert.alert(t('selectRating'), t('tapStarsToRate'))
      return
    }
    if (submittedRef.current) return
    const netState = await NetInfo.fetch()
    if (!netState.isConnected) {
      Alert.alert('No connection', 'Please check your internet connection and try again.')
      return
    }
    submittedRef.current = true
    setLoading(true)
    try {
      const raw = await AsyncStorage.getItem(reviewsKey(user?.id))
      const reviews: any[] = raw ? JSON.parse(raw) : []
      reviews.unshift({
        bookingId,
        rating,
        comment: comment.trim(),
        shopName,
        barberName,
        serviceLabel,
        createdAt: new Date().toISOString(),
      })
      await AsyncStorage.setItem(reviewsKey(user?.id), JSON.stringify(reviews))

      const idRaw    = await AsyncStorage.getItem(reviewedIdsKey(user?.id))
      const reviewed: string[] = idRaw ? JSON.parse(idRaw) : []
      if (bookingId && !reviewed.includes(bookingId)) reviewed.push(bookingId)
      await AsyncStorage.setItem(reviewedIdsKey(user?.id), JSON.stringify(reviewed))

      // Persist to Supabase and update live shop rating via RPC
      try {
        const session = await auth.getSession()
        if (session) {
          const realBookingId = bookingId && !String(bookingId).startsWith('local-') ? bookingId : null
          const { error: rpcError } = await rpc('submit_review', {
            p_booking_id:    realBookingId,
            p_shop_id:       shopId ?? null,
            p_shop_name:     shopName ?? null,
            p_barber_name:   barberName ?? null,
            p_service_label: serviceLabel ?? null,
            p_rating:        rating,
            p_comment:       comment.trim() || null,
          })
          // Non-fatal — local storage write already succeeded
          if (rpcError && typeof __DEV__ !== 'undefined' && __DEV__) {
            console.warn('[ReviewScreen] server submit failed (non-fatal):', rpcError.message)
          }
        }
      } catch (err) { if (typeof __DEV__ !== "undefined" && __DEV__) console.warn("[shortcut]", err) }

      setStep(barberName ? 'barber' : 'done')
    } catch {
      submittedRef.current = false
      Alert.alert('Error', 'Could not submit your review. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // ── Barber rating step ─────────────────────────────────────────
  if (step === 'barber') {
    return (
      <View style={[styles.root, { paddingBottom: insets.bottom + 32 }]}>
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <View style={styles.backBtn} />
          <Text style={styles.headerTitle}>{t('rateYourBarber')}</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.successWrap}>
          <View style={styles.successRing}>
            <Ionicons name="person" size={42} color="#F59E0B" />
          </View>
          <Text style={styles.successTitle}>{t('howWasBarber', { name: barberName ?? '' })}</Text>
          <Text style={styles.successSub}>{t('ratePersonServed')}</Text>

          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((star) => (
              <TouchableOpacity
                key={star}
                onPress={() => handleBarberStarPress(star)}
                activeOpacity={0.8}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              >
                <Animated.View style={{ transform: [{ scale: barberStarAnims[star - 1] }] }}>
                  <Ionicons
                    name={star <= barberRating ? 'star' : 'star-outline'}
                    size={48}
                    color={star <= barberRating ? '#F59E0B' : Colors.border}
                  />
                </Animated.View>
              </TouchableOpacity>
            ))}
          </View>
          {barberRating > 0 && (
            <Text style={styles.ratingLabel}>{RATING_LABELS[barberRating]}</Text>
          )}

          <TouchableOpacity
            style={[styles.doneBtn, barberRating === 0 && styles.submitBtnDisabled]}
            onPress={handleBarberSubmit}
            disabled={barberLoading}
            activeOpacity={0.85}
          >
            <Text style={styles.doneBtnText}>
              {barberLoading ? t('submitting') : t('submitRating')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setStep('done')} activeOpacity={0.7} style={{ marginTop: 4 }}>
            <Text style={styles.skipText}>{t('skip')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    )
  }

  // ── Success state ──────────────────────────────────────────────
  if (step === 'done') {
    return (
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + 32 }]}>
        <View style={styles.successWrap}>
          <View style={styles.successRing}>
            <Ionicons name="star" size={46} color="#F59E0B" />
          </View>
          <Text style={styles.successTitle}>{t('thanksForReview')}</Text>
          <Text style={styles.successSub}>{t('reviewHelpsOthers')}</Text>
          <TouchableOpacity style={styles.doneBtn} onPress={() => navigation.goBack()} activeOpacity={0.85}>
            <Text style={styles.doneBtnText}>{t('done')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    )
  }

  // ── Main form ──────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={22} color={Colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('leaveReview')}</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Booking info */}
        <View style={styles.infoCard}>
          <Text style={styles.infoService}>{serviceLabel ?? 'Service'}</Text>
          {shopName ? <Text style={styles.infoShop}>{shopName}</Text> : null}
          {barberName ? (
            <View style={styles.infoBarberRow}>
              <Ionicons name="person-outline" size={12} color={Colors.textMuted} />
              <Text style={styles.infoBarber}>{barberName}</Text>
            </View>
          ) : null}
        </View>

        {/* Star rating */}
        <View style={styles.starsSection}>
          <Text style={styles.starsPrompt}>{t('howWasExperience')}</Text>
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
                    size={48}
                    color={star <= rating ? '#F59E0B' : Colors.border}
                  />
                </Animated.View>
              </TouchableOpacity>
            ))}
          </View>
          {rating > 0 ? (
            <Text style={styles.ratingLabel}>{RATING_LABELS[rating]}</Text>
          ) : null}
        </View>

        {/* Comment box */}
        <View style={styles.commentSection}>
          <Text style={styles.commentPrompt}>{t('addComment')}</Text>
          <TextInput
            style={styles.commentInput}
            placeholder={t('reviewPlaceholder')}
            placeholderTextColor={Colors.textMuted}
            value={comment}
            onChangeText={setComment}
            multiline
            textAlignVertical="top"
            maxLength={500}
          />
          <Text style={styles.charCount}>{comment.length}/500</Text>
        </View>

        {/* Submit */}
        <TouchableOpacity
          style={[styles.submitBtn, rating === 0 && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={loading || rating === 0}
          activeOpacity={0.85}
        >
          <Text style={styles.submitBtnText}>
            {loading ? t('submitting') : t('submitReview')}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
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
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: Colors.white,
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  headerRight: { width: 40 },

  scroll: { flex: 1 },

  infoCard: {
    margin: Spacing.xl,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  infoService: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.3,
  },
  infoShop: { fontSize: 14, color: Colors.textSecondary, fontWeight: '500' },
  infoBarberRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  infoBarber: { fontSize: 13, color: Colors.textMuted },

  starsSection: {
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.xxl,
    gap: 14,
  },
  starsPrompt: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textSecondary,
    letterSpacing: -0.1,
  },
  starsRow: { flexDirection: 'row', gap: 10 },
  ratingLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F59E0B',
    letterSpacing: 0.3,
  },

  commentSection: {
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.xxl,
    gap: 8,
  },
  commentPrompt: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  commentInput: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: Spacing.md,
    fontSize: 14,
    color: Colors.textPrimary,
    minHeight: 130,
    lineHeight: 21,
  },
  charCount: {
    fontSize: 11,
    color: Colors.textMuted,
    alignSelf: 'flex-end',
  },

  submitBtn: {
    marginHorizontal: Spacing.xl,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  submitBtnDisabled: {
    backgroundColor: Colors.surface2,
    shadowOpacity: 0,
    elevation: 0,
  },
  submitBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: 0.3,
  },

  // Success
  successWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 16,
  },
  successRing: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 4,
  },
  successTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  successSub: {
    fontSize: 14,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  doneBtn: {
    marginTop: 8,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 52,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  doneBtnText: { fontSize: 15, fontWeight: '700', color: Colors.white },
  skipText: { fontSize: 14, color: Colors.textMuted, textDecorationLine: 'underline' },
})
