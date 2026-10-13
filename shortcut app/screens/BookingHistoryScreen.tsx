import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  Easing,
  ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useBooking } from '../context/BookingContext'
import { useShops } from '../context/ShopsContext'
import type { ShopWithDistance } from '../data/shops'
import { canSelfCancelBooking, getBookingStatusTone, isPastBooking, isUpcomingBooking } from '../lib/bookingState'
import { useI18n } from '../context/I18nContext'
import { Colors, Radius, Spacing } from '../theme'

const { width: SW } = Dimensions.get('window')

function FadeInItem({ index, children }: { index: number; children: React.ReactNode }) {
  const anim = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1, duration: 320, delay: 120 + index * 60,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      useNativeDriver: true,
    }).start()
  }, [])
  return (
    <Animated.View style={{
      opacity: anim,
      transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
    }}>
      {children}
    </Animated.View>
  )
}

const HEADER_BG = '#0C1A3E'

type Tab = 'upcoming' | 'past'

function fmt24to12(time: string): string {
  if (!time || !time.includes(':')) return time
  const [h, m] = time.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`
}

export default function BookingHistoryScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'BookingHistory'>>()
  const route = useRoute<RouteProp<RootStackParamList, 'BookingHistory'>>()
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const { bookings, cancelBooking, syncError, refreshBookings } = useBooking()
  const { shops } = useShops()
  const highlightId: string | undefined = route.params?.highlightId
  const [activeTab, setActiveTab] = useState<Tab>('upcoming')
  const TODAY = new Date().toISOString().slice(0, 10)

  const fadeAnim      = useRef(new Animated.Value(0)).current
  const slideAnim     = useRef(new Animated.Value(-16)).current
  const highlightAnim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const sorted = useMemo(
    () => [...bookings].sort((a: any, b: any) => {
      // Parse ISO date strings safely — malformed or missing dateKey sorts to the end
      const ta = a.dateKey ? new Date(a.dateKey).getTime() : 0
      const tb = b.dateKey ? new Date(b.dateKey).getTime() : 0
      return tb - ta
    }),
    [bookings],
  )

  const upcoming = useMemo(
    () => sorted.filter((b: any) => isUpcomingBooking(b, TODAY)),
    [sorted, TODAY],
  )
  const past = useMemo(
    () => sorted.filter((b: any) => isPastBooking(b, TODAY)),
    [sorted, TODAY],
  )

  // Auto-switch to the right tab and pulse the highlighted card when arriving from a notification
  useEffect(() => {
    if (!highlightId) return
    const isInUpcoming = upcoming.some((b: any) => b.id === highlightId)
    setActiveTab(isInUpcoming ? 'upcoming' : 'past')
    Animated.loop(
      Animated.sequence([
        Animated.timing(highlightAnim, { toValue: 1, duration: 450, useNativeDriver: false }),
        Animated.timing(highlightAnim, { toValue: 0, duration: 450, useNativeDriver: false }),
      ]),
      { iterations: 4 },
    ).start()
  }, [highlightId, upcoming])

  const list = activeTab === 'upcoming' ? upcoming : past

  return (
    <View style={styles.root}>
      {/* Header */}
      <Animated.View
        style={[styles.header, { paddingTop: insets.top + 12 }, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={SW} height={130}>
            <Circle cx={SW + 10} cy={-10} r={160} fill="rgba(255,255,255,0.034)" />
            <Circle cx={-16} cy={130} r={120} fill="rgba(255,255,255,0.025)" />
            <Circle cx={SW * 0.6} cy={60} r={200} fill="rgba(59,130,246,0.065)" />
          </Svg>
        </View>
        <View style={styles.headerInner}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.8}>
            <Ionicons name="arrow-back" size={20} color={Colors.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('myBookings')}</Text>
          <View style={{ width: 40 }} />
        </View>
        <Text style={styles.headerSub}>
          {upcoming.length} {t('upcoming')} · {past.length} {t('past')}
        </Text>
      </Animated.View>

      {/* Tabs — segmented control */}
      <View style={styles.tabRow}>
        <View style={styles.tabToggle}>
          {(['upcoming', 'past'] as Tab[]).map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[styles.tab, activeTab === tab && styles.tabActive]}
              onPress={() => setActiveTab(tab)}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
                {tab === 'upcoming' ? `${t('upcoming')} (${upcoming.length})` : `${t('past')} (${past.length})`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {syncError && (
          <TouchableOpacity style={styles.syncErrorBanner} onPress={refreshBookings} activeOpacity={0.8}>
            <Ionicons name="cloud-offline-outline" size={14} color="#D97706" />
            <Text style={styles.syncErrorText}>{t('syncErrorMsg')}</Text>
          </TouchableOpacity>
        )}
        {list.length === 0 ? (
          <View style={styles.emptyWrap}>
            <View style={styles.emptyIcon}>
              <Ionicons
                name={activeTab === 'upcoming' ? 'calendar-outline' : 'time-outline'}
                size={32}
                color={Colors.blue}
              />
            </View>
            <Text style={styles.emptyTitle}>
              {activeTab === 'upcoming' ? t('noUpcomingBookings') : t('noPastBookings')}
            </Text>
            <Text style={styles.emptyText}>
              {activeTab === 'upcoming' ? t('bookFromHome') : t('completedHere')}
            </Text>
            {activeTab === 'upcoming' && (
              <TouchableOpacity
                style={styles.bookBtn}
                onPress={() => navigation.navigate('MainTabs')}
                activeOpacity={0.85}
              >
                <Text style={styles.bookBtnText}>{t('browseShops')}</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          list.map((b: any, index: number) => {
            const tone = getBookingStatusTone(b, TODAY)
            const isPast = tone === 'completed'
            const isCancelled = b.status === 'cancelled'
            const isPendingPayment = tone === 'pending_payment'
            const isFailedPayment = tone === 'failed'
            const needsRefund = tone === 'refund_required'
            const accentColor = isCancelled || needsRefund || isFailedPayment
              ? Colors.error
              : isPast
                ? Colors.success
                : isPendingPayment
                  ? '#D97706'
                  : Colors.blue
            const isHighlighted = b.id === highlightId
            const highlightBorderColor = highlightAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [Colors.border, Colors.blue],
            })
            return (
              <FadeInItem key={b.id} index={index}>
              <Animated.View style={[
                styles.card,
                isCancelled && styles.cardCancelled,
                isHighlighted && { borderColor: highlightBorderColor },
              ]}>
                <View style={[styles.cardAccent, { backgroundColor: accentColor }]} />
                {/* Status badge */}
                <View style={styles.cardTop}>
                  <View style={[
                    styles.statusBadge,
                    isCancelled || needsRefund || isFailedPayment
                      ? styles.statusCancelled
                      : isPast
                        ? styles.statusCompleted
                        : isPendingPayment
                          ? styles.statusPending
                          : styles.statusConfirmed,
                  ]}>
                    <Ionicons
                      name={
                        isCancelled || needsRefund || isFailedPayment
                          ? 'alert-circle'
                          : isPast
                            ? 'checkmark-circle'
                            : 'time-outline'
                      }
                      size={11}
                      color={
                        isCancelled || needsRefund || isFailedPayment
                          ? Colors.error
                          : isPast
                            ? Colors.success
                            : isPendingPayment
                              ? '#D97706'
                              : Colors.blue
                      }
                    />
                    <Text style={[
                      styles.statusText,
                      isCancelled || needsRefund || isFailedPayment
                        ? { color: Colors.error }
                        : isPast
                          ? { color: Colors.success }
                          : isPendingPayment
                            ? { color: '#D97706' }
                            : { color: Colors.blue },
                    ]}>
                      {
                        isCancelled
                          ? t('cancelledStatus')
                          : isFailedPayment
                            ? t('paymentFailedStatus')
                          : needsRefund
                            ? t('refundRequired')
                            : isPast
                              ? t('completedStatus')
                              : isPendingPayment
                                ? t('paymentPending')
                                : t('confirmedStatus')
                      }
                    </Text>
                  </View>
                  <Text style={styles.dateText}>{b.dateKey}</Text>
                </View>

                <Text style={styles.service} numberOfLines={1}>
                  {b.serviceLabel || 'Booking'}
                </Text>
                <Text style={styles.shop} numberOfLines={1}>
                  {b.shopName ?? b.shopId}
                </Text>
                {b.barberName ? (
                  <View style={styles.barberRow}>
                    <Ionicons name="person-outline" size={12} color={Colors.textMuted} />
                    <Text style={styles.barber}>{b.barberName}</Text>
                  </View>
                ) : null}
                <View style={styles.timeRow}>
                  <Ionicons name="time-outline" size={12} color={Colors.textMuted} />
                  <Text style={styles.time}>{fmt24to12(b.time ?? b.slot ?? '')}</Text>
                </View>

                {/* Actions */}
                <View style={styles.actions}>
                  {!isPast && !isCancelled && !isPendingPayment && !needsRefund && !isFailedPayment && (
                    canSelfCancelBooking(b) ? (
                      <TouchableOpacity
                        style={styles.cancelBtn}
                        onPress={() => navigation.navigate('Cancellation', { bookingId: b.id })}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.cancelBtnText}>{t('cancel')}</Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={[styles.cancelBtn, { opacity: 0.6 }]}>
                        <Text style={styles.cancelBtnText}>{t('supportOnly')}</Text>
                      </View>
                    )
                  )}
                  {isPast && !isCancelled && !needsRefund && !isFailedPayment && (
                    <TouchableOpacity
                      style={styles.reviewBtn}
                      onPress={() => navigation.navigate('Review', {
                        bookingId:    b.id,
                        shopId:       b.shopId,
                        shopName:     b.shopName ?? b.shopId,
                        barberName:   b.barberName,
                        serviceLabel: b.serviceLabel,
                        dateKey:      b.dateKey,
                      })}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="star-outline" size={13} color="#F59E0B" />
                      <Text style={styles.reviewBtnText}>{t('leaveReview')}</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.rebookBtn}
                    onPress={() => {
                      const shop = shops.find(s => s.id === b.shopId)
                      if (shop) navigation.navigate('Booking', { shop: shop as ShopWithDistance })
                      else navigation.navigate('MainTabs')
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="repeat-outline" size={13} color={Colors.blue} />
                    <Text style={styles.rebookBtnText}>{t('rebook')}</Text>
                  </TouchableOpacity>
                </View>
              </Animated.View>
              </FadeInItem>
            )
          })
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
    overflow: 'hidden',
  },
  headerInner: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: {
    flex: 1, fontSize: 17, fontWeight: '700', color: Colors.white,
    textAlign: 'center', letterSpacing: -0.2,
  },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.45)', fontWeight: '500', marginLeft: 2 },

  tabRow: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tabToggle: {
    flexDirection: 'row',
    backgroundColor: Colors.surface1,
    borderRadius: Radius.full,
    padding: 3,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tab: { flex: 1, paddingVertical: 9, borderRadius: Radius.full, alignItems: 'center' },
  tabActive: {
    backgroundColor: Colors.white,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 2,
  },
  tabText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
  tabTextActive: { color: Colors.textPrimary, fontWeight: '700' },

  list: { padding: Spacing.lg },

  emptyWrap: { alignItems: 'center', paddingTop: 80, gap: 12, paddingHorizontal: 32 },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: Colors.textSecondary },
  emptyText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', lineHeight: 20 },
  bookBtn: {
    marginTop: 8,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 12,
    paddingHorizontal: 32,
  },
  bookBtnText: { fontSize: 14, fontWeight: '700', color: Colors.white },

  card: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    paddingLeft: Spacing.lg + 4,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
    overflow: 'hidden',
  },
  cardAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  cardCancelled: { opacity: 0.6 },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  statusConfirmed: { backgroundColor: Colors.blueSoft },
  statusPending: { backgroundColor: '#FEF3C7' },
  statusCompleted: { backgroundColor: Colors.successBg },
  statusCancelled: { backgroundColor: Colors.errorBg },
  statusText: { fontSize: 11, fontWeight: '700' },
  dateText: { fontSize: 12, color: Colors.textMuted, fontWeight: '500' },
  service: { fontSize: 17, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.2, marginBottom: 3 },
  shop: { fontSize: 13, color: Colors.textSecondary, fontWeight: '500', marginBottom: 4 },
  barberRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  barber: { fontSize: 12, color: Colors.textMuted },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 12 },
  time: { fontSize: 13, color: Colors.textSecondary, fontWeight: '500' },

  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.error + '50',
    backgroundColor: Colors.errorBg,
  },
  cancelBtnText: { fontSize: 12, fontWeight: '600', color: Colors.error },
  reviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B40',
  },
  reviewBtnText: { fontSize: 12, fontWeight: '700', color: '#D97706' },
  rebookBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.blueSoft,
    borderWidth: 1,
    borderColor: Colors.blue + '30',
  },
  rebookBtnText: { fontSize: 12, fontWeight: '600', color: Colors.blue },

  syncErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderRadius: Radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#F59E0B40',
  },
  syncErrorText: { fontSize: 13, fontWeight: '600', color: '#D97706', flex: 1 },
})
