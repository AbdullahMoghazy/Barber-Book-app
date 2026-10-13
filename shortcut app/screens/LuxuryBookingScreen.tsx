import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react'
import {
  Alert, View, Text, ScrollView, TouchableOpacity, StyleSheet,
  StatusBar, Animated, Easing, LayoutAnimation, Platform, UIManager, ActivityIndicator, RefreshControl,
} from 'react-native'
import { Image } from 'expo-image'
import PressableScale from '../components/PressableScale'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Colors, Spacing, Radius } from '../theme'
import type { ShopWithDistance } from '../data/shops'
import { loadBarberSlotsMapForDate } from '../data/shops'
import { getServiceById } from '../data/services'
import { dbQuery } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBooking } from '../context/BookingContext'
import { useI18n } from '../context/I18nContext'

if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true)

const HEADER_BG = '#0C1A3E'
const COLUMN_W  = 96

function fmtTimeParts(time: string): { main: string; period: string } {
  if (!time || !time.includes(':')) return { main: time, period: '' }
  const [h, m] = time.split(':').map(Number)
  const period = h >= 12 ? 'PM' : 'AM'
  const h12    = h % 12 || 12
  return { main: `${h12}:${String(m).padStart(2, '0')}`, period }
}

function fmt24to12(time: string): string {
  const { main, period } = fmtTimeParts(time)
  return period ? `${main} ${period}` : main
}

// Returns true when a slot's start time has already passed on today's date.
function isSlotInPast(dateKey: string, slot: string): boolean {
  const now = new Date()
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  if (dateKey !== todayKey) return false
  const [h, m] = slot.split(':').map(Number)
  return h * 60 + m < now.getHours() * 60 + now.getMinutes()
}

function slotToMin(slot: string): number {
  const [h, m] = slot.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function minToSlot(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

// Returns closing time in minutes from a hours string like "09:00 - 21:00"
function parseClosingMin(hours: string): number {
  const m24 = hours.match(/(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})/)
  if (m24) return parseInt(m24[3]) * 60 + parseInt(m24[4])
  const m12 = hours.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*[–\-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i)
  if (m12) {
    let eh = parseInt(m12[4]), em = parseInt(m12[5] ?? '0')
    if (/pm/i.test(m12[6]) && eh !== 12) eh += 12
    if (/am/i.test(m12[6]) && eh === 12) eh = 0
    return eh * 60 + em
  }
  return 21 * 60
}

// ── Animated slot chip ────────────────────────────────────────────────────────
interface SlotChipProps {
  slot: string
  isBooked: boolean
  isPast: boolean
  isSelected: boolean
  index: number
  onPress: () => void
}

function SlotChip({ slot, isBooked, isPast, isSelected, index, onPress }: SlotChipProps) {
  const anim = useRef(new Animated.Value(0)).current
  const { main, period } = fmtTimeParts(slot)

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 260,
      delay: Math.min(index, 18) * 28,
      easing: Easing.bezier(0.16, 1, 0.3, 1),
      useNativeDriver: true,
    }).start()
  }, [])

  const animStyle = {
    opacity: anim,
    transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  }

  if (isPast) {
    return (
      <Animated.View style={[styles.slotChip, styles.slotChipBooked, animStyle]}>
        <Text style={styles.slotMainBooked}>{main}</Text>
        <Text style={styles.slotPeriodBooked}>{period}</Text>
        <Ionicons name="time-outline" size={8} color={Colors.textMuted} style={{ marginTop: 2, opacity: 0.5 }} />
      </Animated.View>
    )
  }

  if (isBooked) {
    return (
      <Animated.View style={[styles.slotChip, styles.slotChipBooked, animStyle]}>
        <Text style={styles.slotMainBooked}>{main}</Text>
        <Text style={styles.slotPeriodBooked}>{period}</Text>
        <Ionicons name="lock-closed" size={8} color={Colors.textMuted} style={{ marginTop: 2, opacity: 0.5 }} />
      </Animated.View>
    )
  }

  return (
    <Animated.View style={animStyle}>
      <PressableScale onPress={onPress} activeScale={0.93}>
        <View style={[styles.slotChip, isSelected && styles.slotChipSel]}>
          <Text style={[styles.slotMain, isSelected && styles.slotMainSel]}>{main}</Text>
          <Text style={[styles.slotPeriod, isSelected && styles.slotPeriodSel]}>{period}</Text>
          {isSelected && (
            <View style={styles.slotCheckDot}>
              <Ionicons name="checkmark" size={8} color="#fff" />
            </View>
          )}
        </View>
      </PressableScale>
    </Animated.View>
  )
}

function buildSlots(startMin: number, endMin: number): string[] {
  const slots: string[] = []
  for (let t = startMin; t <= endMin; t += 30) {
    slots.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`)
  }
  return slots
}

function generateSlotsFromHours(hours: string): string[] {
  if (!hours) return []
  // 24h: "9:00 - 21:00" or "9:00 – 21:00"
  const m24 = hours.match(/(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})/)
  if (m24) {
    return buildSlots(parseInt(m24[1]) * 60 + parseInt(m24[2]), parseInt(m24[3]) * 60 + parseInt(m24[4]) - 30)
  }
  // 12h: "9:00 AM - 10:00 PM" or "9AM-10PM"
  const m12 = hours.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*[–\-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i)
  if (m12) {
    let sh = parseInt(m12[1]), sm = parseInt(m12[2] ?? '0')
    let eh = parseInt(m12[4]), em = parseInt(m12[5] ?? '0')
    if (/pm/i.test(m12[3]) && sh !== 12) sh += 12
    if (/am/i.test(m12[3]) && sh === 12) sh = 0
    if (/pm/i.test(m12[6]) && eh !== 12) eh += 12
    if (/am/i.test(m12[6]) && eh === 12) eh = 0
    return buildSlots(sh * 60 + sm, eh * 60 + em - 30)
  }
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[LuxuryBookingScreen] Could not parse hours:', hours)
  return buildSlots(9 * 60, 21 * 60 - 30)
}

interface DateItem { key: string; day: string; num: number }

function buildDates(count = 14): DateItem[] {
  const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
  const today = new Date()
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(today)
    d.setDate(today.getDate() + i)
    return {
      key: `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`,
      day: DAYS[d.getDay()],
      num: d.getDate(),
    }
  })
}

interface BookingService { id: string; label: string; icon: string; priceFrom: number }

const MEN_BOOKING_SERVICES: BookingService[] = [
  { id: 'haircut',        label: 'Haircut',       icon: 'cut-outline',           priceFrom: 200 },
  { id: 'beard-trim',     label: 'Beard',          icon: 'man-outline',           priceFrom: 150 },
  { id: 'hair-treatment', label: 'Hair Treatment', icon: 'medical-outline',       priceFrom: 350 },
  { id: 'lineup',         label: 'Lineup',         icon: 'remove-circle-outline', priceFrom: 100 },
  { id: 'face-cleansing', label: 'Face Cleansing', icon: 'water-outline',         priceFrom: 200 },
]
const WOMEN_BOOKING_SERVICES: BookingService[] = [
  { id: 'hair-cut-female', label: 'Haircut',      icon: 'cut-outline',           priceFrom: 400 },
  { id: 'blowout',         label: 'Blowout',       icon: 'color-wand-outline',    priceFrom: 300 },
  { id: 'hair-color',      label: 'Hair Coloring', icon: 'color-palette-outline', priceFrom: 600 },
  { id: 'manicure',        label: 'Nails',          icon: 'hand-left-outline',    priceFrom: 250 },
]

export default function LuxuryBookingScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Booking'>>()
  const route      = useRoute<RouteProp<RootStackParamList, 'Booking'>>()
  const insets     = useSafeAreaInsets()
  const shop: ShopWithDistance = route.params?.shop
  const { isSignedIn } = useAuth()
  const { isSlotTaken } = useBooking()
  const { t } = useI18n()

  useEffect(() => {
    if (!shop?.id) {
      Alert.alert('Shop not found', 'This shop is no longer available.')
      navigation.goBack()
    }
    // shop and navigation are stable refs from route params and useNavigation — no need to re-run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dates = useMemo(() => buildDates(14), [])
  const [selectedDateKey,    setSelectedDateKey]    = useState(dates[0].key)
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([])
  const [expandedBarberIds,  setExpandedBarberIds]  = useState<Set<string>>(new Set())
  const [slotsLoadingIds,    setSlotsLoadingIds]    = useState<Set<string>>(new Set())
  const [selectedSlot,       setSelectedSlot]       = useState<{ barberId: string; slot: string } | null>(null)
  const [liveSlots,          setLiveSlots]          = useState<Record<string, { slot: string; isBooked: boolean }[]>>({})
  const [refreshing,         setRefreshing]         = useState(false)
  const [slotsRefreshKey,    setSlotsRefreshKey]    = useState(0)
  const [reviews,            setReviews]            = useState<{ rating: number; comment: string | null; barber_name: string | null; created_at: string }[]>([])

  const confirmSlide = useRef(new Animated.Value(80)).current
  const confirmFade  = useRef(new Animated.Value(0)).current
  const canConfirm   = !!selectedSlot && selectedServiceIds.length > 0
  // Stable ref so handleBarberPress never becomes a new function on expansion
  const expandedBarberIdsRef = useRef(expandedBarberIds)
  expandedBarberIdsRef.current = expandedBarberIds

  const bookingServices = useMemo<BookingService[]>(() => {
    if (shop?.gender === 'female') return WOMEN_BOOKING_SERVICES
    if (shop?.gender === 'male')   return MEN_BOOKING_SERVICES
    return [...MEN_BOOKING_SERVICES, ...WOMEN_BOOKING_SERVICES]
  }, [shop?.gender])

  const selectedServices = useMemo(
    () => bookingServices.filter(s => selectedServiceIds.includes(s.id)),
    [bookingServices, selectedServiceIds],
  )
  const selectedServiceLabel       = useMemo(() => selectedServices.map(s => s.label).join(', '), [selectedServices])
  const selectedServiceTotalPrice  = useMemo(() => selectedServices.reduce((sum, s) => sum + s.priceFrom, 0), [selectedServices])
  const selectedBarber             = useMemo(() => shop?.barbers?.find(b => b.id === selectedSlot?.barberId) ?? null, [shop, selectedSlot])
  // Sum of durationMin for all selected services. Falls back to 30 min when no services chosen.
  const selectedTotalDuration      = useMemo(() => {
    if (selectedServiceIds.length === 0) return 30
    return Math.max(30, selectedServiceIds.reduce((sum, id) => {
      return sum + (getServiceById(id)?.durationMin ?? 30)
    }, 0))
  }, [selectedServiceIds])

  // ── Slot loading ────────────────────────────────────────────────────────────

  useEffect(() => {
    setSelectedSlot(null)
    setLiveSlots({})
  }, [selectedDateKey])

  // Load slots for newly expanded barbers
  const prevExpandedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const newIds = [...expandedBarberIds].filter(id => !prevExpandedRef.current.has(id))
    prevExpandedRef.current = new Set(expandedBarberIds)
    if (newIds.length === 0) return
    let cancelled = false
    setSlotsLoadingIds(prev => new Set([...prev, ...newIds]))
    ;(async () => {
      try {
        const grouped = await loadBarberSlotsMapForDate(newIds, selectedDateKey)
        if (!cancelled) setLiveSlots(prev => ({ ...prev, ...grouped }))
      } finally {
        if (!cancelled) {
          setSlotsLoadingIds(prev => {
            const next = new Set(prev)
            for (const barberId of newIds) next.delete(barberId)
            return next
          })
        }
      }
    })()
    return () => { cancelled = true }
  }, [expandedBarberIds])

  // Reload ALL expanded barbers on date change or pull-to-refresh only.
  // Barber expansion is handled by the effect above — keeping expandedBarberIds
  // out of this dep array prevents a double-fetch every time a barber is tapped.
  useEffect(() => {
    const ids = [...expandedBarberIdsRef.current]
    if (ids.length === 0) { setRefreshing(false); return }
    let cancelled = false
    setSlotsLoadingIds(new Set(ids))
    ;(async () => {
      try {
        const grouped = await loadBarberSlotsMapForDate(ids, selectedDateKey)
        if (!cancelled) setLiveSlots(prev => ({ ...prev, ...grouped }))
      } catch { /* non-fatal — stale slots are acceptable */ }
      finally {
        if (!cancelled) { setSlotsLoadingIds(new Set()); setRefreshing(false) }
      }
    })()
    return () => { cancelled = true }
  }, [selectedDateKey, slotsRefreshKey])

  // Auto-refresh every 30s while any barber is expanded
  const hasExpanded = expandedBarberIds.size > 0
  useEffect(() => {
    if (!hasExpanded) return
    const timer = setInterval(() => setSlotsRefreshKey(k => k + 1), 30_000)
    return () => clearInterval(timer)
  }, [hasExpanded])

  // Fetch reviews
  useEffect(() => {
    if (!shop?.name) return
    let cancelled = false
    ;(async () => {
      try {
        const { data } = await dbQuery<{ rating: number; comment: string | null; barber_name: string | null; created_at: string }>(
          'reviews',
          { shop_id: `eq.${shop.id}`, select: 'rating,comment,barber_name,created_at', order: 'created_at.desc', limit: '5' },
        )
        if (!cancelled && data && data.length > 0) setReviews(data)
      } catch {}
    })()
    return () => { cancelled = true }
  }, [shop?.name])

  // Confirm bar animation
  useEffect(() => {
    if (canConfirm) {
      Animated.parallel([
        Animated.spring(confirmSlide, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 340, mass: 0.9 }),
        Animated.timing(confirmFade,  { toValue: 1, duration: 180, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true }),
      ]).start()
    } else {
      Animated.parallel([
        Animated.timing(confirmSlide, { toValue: 80, duration: 160, easing: Easing.bezier(0.77, 0, 0.175, 1), useNativeDriver: true }),
        Animated.timing(confirmFade,  { toValue: 0,  duration: 120, easing: Easing.bezier(0.77, 0, 0.175, 1), useNativeDriver: true }),
      ]).start()
    }
  }, [canConfirm])

  const handleBarberPress = useCallback((barberId: string) => {
    LayoutAnimation.configureNext({
      duration: 320,
      create:  { type: LayoutAnimation.Types.spring, property: LayoutAnimation.Properties.opacity, springDamping: 0.75 },
      update:  { type: LayoutAnimation.Types.spring, springDamping: 0.75 },
      delete:  { type: LayoutAnimation.Types.spring, property: LayoutAnimation.Properties.opacity, springDamping: 0.75 },
    })
    // Read from ref so this callback stays stable (never recreated on expansion)
    const isCurrentlyExpanded = expandedBarberIdsRef.current.has(barberId)
    setExpandedBarberIds(prev => {
      const next = new Set(prev)
      if (next.has(barberId)) { next.delete(barberId) } else { next.add(barberId) }
      return next
    })
    if (isCurrentlyExpanded) {
      setSelectedSlot(prev => prev?.barberId === barberId ? null : prev)
    }
  }, [])

  const handleSlotPress = useCallback((barberId: string, slot: string) => {
    setSelectedSlot({ barberId, slot })
  }, [])

  const handleConfirm = useCallback(() => {
    if (!selectedBarber || !selectedSlot || selectedServices.length === 0) return
    if (!isSignedIn) {
      Alert.alert('Sign in required', 'Please sign in to complete your booking.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign In', onPress: () => navigation.navigate('Login') },
      ])
      return
    }
    navigation.navigate('Payment', {
      shopId:             shop.id,
      shopName:           shop.name,
      barberId:           selectedBarber.id,
      barberName:         selectedBarber.name,
      time:               selectedSlot.slot,
      dateKey:            selectedDateKey,
      serviceId:          selectedServices[0].id,
      serviceIds:         selectedServices.map(s => s.id),
      serviceLabel:       selectedServiceLabel,
      serviceLabels:      selectedServices.map(s => s.label),
      servicePrice:       selectedServiceTotalPrice,
      serviceDurationMin: selectedTotalDuration,
    })
  }, [selectedBarber, selectedSlot, selectedServices, selectedServiceLabel, selectedServiceTotalPrice, selectedDateKey, shop, navigation])

  const onRefresh = useCallback(() => {
    if (expandedBarberIds.size === 0) { setRefreshing(false); return }
    setRefreshing(true)
    setSlotsRefreshKey(k => k + 1)
  }, [expandedBarberIds])

  const getSlotsForBarber = useCallback((barberId: string): { slot: string; isBooked: boolean; isPast: boolean }[] => {
    const allSlots = generateSlotsFromHours(shop?.hours || '09:00 - 21:00')
    const live = liveSlots[barberId]
    const bookedMap = new Map<string, boolean>()
    if (live !== undefined) {
      for (const { slot, isBooked } of live) bookedMap.set(slot, isBooked)
    }

    const closingMin    = parseClosingMin(shop?.hours || '09:00 - 21:00')
    const durMin        = selectedTotalDuration
    const numSlotsNeeded = Math.ceil(durMin / 30)

    // A start slot is unavailable when:
    //  1. Service can't finish before closing time, OR
    //  2. Any of the covered 30-min blocks are marked booked in barber_availability, OR
    //  3. The time interval overlaps with a locally-known booking (catches same-session races)
    const isStartUnavailable = (slot: string): boolean => {
      const startMin = slotToMin(slot)
      if (startMin + durMin > closingMin) return true
      for (let i = 0; i < numSlotsNeeded; i++) {
        if (bookedMap.get(minToSlot(startMin + i * 30)) ?? false) return true
      }
      if (shop?.id && isSlotTaken(shop.id, barberId, selectedDateKey, slot, durMin)) return true
      return false
    }

    const toEntry = (slot: string) => ({
      slot,
      isPast:   isSlotInPast(selectedDateKey, slot),
      isBooked: isStartUnavailable(slot),
    })

    if (allSlots.length > 0) return allSlots.map(toEntry)
    // live only contains booked slots — never use it as the slot grid.
    // Fall back to the barber's static availability slots instead.
    return (shop?.barbers?.find(b => b.id === barberId)?.availability?.slots ?? []).map(toEntry)
  }, [liveSlots, shop, isSlotTaken, selectedDateKey, selectedTotalDuration])

  if (!shop?.id) return null

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={HEADER_BG} />

      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={22} color={Colors.white} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>{shop?.name ?? 'Book'}</Text>
          {shop?.location ? (
            <View style={styles.headerMeta}>
              <Ionicons name="location-sharp" size={11} color="rgba(255,255,255,0.55)" />
              <Text style={styles.headerSub}>{shop.location}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.headerRight} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: insets.bottom + (canConfirm ? 120 : 48) }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.blue}
            colors={[Colors.blue]}
          />
        }
      >
        {/* Date strip */}
        <View style={styles.dateSection}>
          <Text style={styles.sectionLabel}>SELECT DATE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateRow}>
            {dates.map((date, i) => {
              const sel = date.key === selectedDateKey
              return (
                <PressableScale key={date.key} style={styles.datePill} onPress={() => setSelectedDateKey(date.key)} activeScale={0.92}>
                  <Text style={[styles.dayLabel, sel && styles.dayLabelSel]}>{i === 0 ? 'Today' : date.day}</Text>
                  <View style={[styles.dateCircle, sel && styles.dateCircleSel]}>
                    <Text style={[styles.dateNum, sel && styles.dateNumSel]}>{date.num}</Text>
                  </View>
                </PressableScale>
              )
            })}
          </ScrollView>
        </View>

        {/* Services */}
        <View style={styles.servicesSection}>
          <Text style={styles.sectionLabel}>SELECT SERVICES{selectedServiceIds.length > 0 ? ` (${selectedServiceIds.length})` : ''}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.servicesRow}>
            {bookingServices.map(service => {
              const sel = selectedServiceIds.includes(service.id)
              return (
                <PressableScale
                  key={service.id}
                  style={[styles.serviceChip, sel && styles.serviceChipSel]}
                  onPress={() => setSelectedServiceIds(prev =>
                    prev.includes(service.id) ? prev.filter(id => id !== service.id) : [...prev, service.id]
                  )}
                  activeScale={0.95}
                >
                  <View style={styles.serviceChipTop}>
                    {sel
                      ? <Ionicons name="checkmark-circle" size={14} color={Colors.white} />
                      : <Ionicons name={service.icon as any} size={14} color={Colors.blue} />}
                    <Text style={[styles.serviceChipLabel, sel && styles.serviceChipLabelSel]}>{service.label}</Text>
                  </View>
                  <Text style={[styles.serviceChipPrice, sel && styles.serviceChipPriceSel]}>EGP {service.priceFrom}</Text>
                </PressableScale>
              )
            })}
          </ScrollView>
        </View>

        {/* ── Barbers + inline slot columns ─────────────────────────────── */}
        <View style={styles.barbersSection}>
          <Text style={styles.sectionLabel}>CHOOSE YOUR BARBER</Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.barberRow}
            // Disable vertical paging so the inner slot ScrollViews can scroll
            scrollEventThrottle={16}
          >
            {(shop?.barbers ?? []).map(barber => {
              const isExpanded = expandedBarberIds.has(barber.id)
              const hasSlot    = selectedSlot?.barberId === barber.id
              const slots      = getSlotsForBarber(barber.id)
              const loading    = slotsLoadingIds.has(barber.id)

              return (
                <View key={barber.id} style={styles.barberColumn}>
                  {/* Avatar */}
                  <PressableScale onPress={() => handleBarberPress(barber.id)} activeScale={0.93}>
                    <View style={styles.barberAvatarWrap}>
                      <View style={[
                        styles.barberCircle,
                        isExpanded && styles.barberCircleSel,
                        hasSlot    && styles.barberCircleBooked,
                      ]}>
                        <Image
                          source={{ uri: barber.photo }}
                          style={styles.barberCircleImg}
                          contentFit="cover"
                          transition={150}
                          cachePolicy="memory-disk"
                        />
                        {hasSlot && (
                          <View style={styles.barberCheck}>
                            <Ionicons name="checkmark" size={10} color={Colors.white} />
                          </View>
                        )}
                      </View>
                      <Text style={[styles.barberName, isExpanded && styles.barberNameSel]} numberOfLines={2}>
                        {barber.name}
                      </Text>
                      <View style={styles.barberStarRow}>
                        <Ionicons name="star" size={10} color="#F59E0B" />
                        <Text style={styles.barberStarText}>{barber.rating}</Text>
                      </View>
                    </View>
                  </PressableScale>

                  {/* Slot chips — roll down under avatar when expanded */}
                  {isExpanded && (
                    <ScrollView
                      style={styles.slotColumn}
                      showsVerticalScrollIndicator={false}
                      nestedScrollEnabled
                    >
                      {loading ? (
                        <View style={styles.slotLoading}>
                          <ActivityIndicator size="small" color={Colors.blue} />
                        </View>
                      ) : slots.length === 0 ? (
                        <Text style={styles.noSlotsSmall}>{t('noSlots')}</Text>
                      ) : slots.map(({ slot, isBooked, isPast }, idx) => (
                        <SlotChip
                          key={slot}
                          slot={slot}
                          isBooked={isBooked}
                          isPast={isPast}
                          isSelected={selectedSlot?.barberId === barber.id && selectedSlot.slot === slot}
                          index={idx}
                          onPress={() => { if (!isPast && !isBooked) handleSlotPress(barber.id, slot) }}
                        />
                      ))}
                    </ScrollView>
                  )}
                </View>
              )
            })}
          </ScrollView>

          {hasExpanded && (
            <Text style={styles.tapHint}>{t('tapTimeHint')}</Text>
          )}
        </View>

        {/* Reviews */}
        {reviews.length > 0 && (
          <View style={styles.reviewsSection}>
            <Text style={styles.sectionLabel}>CUSTOMER REVIEWS</Text>
            {reviews.map((r, i) => (
              <View key={i} style={styles.reviewCard}>
                <View style={styles.reviewTop}>
                  <View style={styles.reviewStars}>
                    {[1,2,3,4,5].map(s => (
                      <Ionicons key={s} name="star" size={11} color={s <= r.rating ? '#F59E0B' : Colors.border} />
                    ))}
                  </View>
                  {r.barber_name ? <Text style={styles.reviewBarber}>{r.barber_name}</Text> : null}
                  <Text style={styles.reviewDate}>{r.created_at?.slice(0, 10)}</Text>
                </View>
                {r.comment ? <Text style={styles.reviewComment} numberOfLines={3}>{r.comment}</Text> : null}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Sticky confirm bar */}
      <Animated.View
        style={[
          styles.confirmBar,
          { paddingBottom: insets.bottom + Spacing.md },
          { opacity: confirmFade, transform: [{ translateY: confirmSlide }] },
        ]}
        pointerEvents={canConfirm ? 'auto' : 'none'}
      >
        <View style={styles.confirmInfo}>
          <Text style={styles.confirmName}>{selectedBarber?.name}</Text>
          <Text style={styles.confirmMeta} numberOfLines={1}>
            {selectedServiceLabel}{'  ·  '}{selectedSlot ? fmt24to12(selectedSlot.slot) : ''}
          </Text>
          <Text style={styles.confirmPrice}>EGP {selectedServiceTotalPrice}</Text>
        </View>
        <PressableScale onPress={handleConfirm} activeScale={0.95}>
          <View style={styles.confirmBtn}>
            <Text style={styles.confirmBtnText}>{t('bookNow')}</Text>
          </View>
        </PressableScale>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: Colors.bg },
  scroll: { flex: 1 },

  header: {
    backgroundColor: HEADER_BG,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  backBtn:      { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerRight:  { width: 40 },
  headerTitle:  { fontSize: 17, fontWeight: '700', color: Colors.white, letterSpacing: -0.2 },
  headerMeta:   { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
  headerSub:    { fontSize: 12, color: 'rgba(255,255,255,0.55)', fontWeight: '500' },

  dateSection: {
    paddingTop: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.5,
    color: Colors.textMuted,
    marginBottom: Spacing.md,
    textTransform: 'uppercase',
  },
  dateRow:  { gap: Spacing.sm, paddingRight: Spacing.lg },
  datePill: { alignItems: 'center', paddingHorizontal: 2 },
  dayLabel: {
    fontSize: 10, fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  dayLabelSel:  { color: Colors.blue },
  dateCircle:   { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface0, borderWidth: 1.5, borderColor: Colors.border },
  dateCircleSel:{ backgroundColor: Colors.blue, borderColor: Colors.blue },
  dateNum:      { fontSize: 16, fontWeight: '700', color: Colors.textSecondary },
  dateNumSel:   { color: Colors.white },

  servicesSection: {
    paddingTop: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  servicesRow:       { gap: Spacing.sm, paddingRight: Spacing.lg },
  serviceChip:       { paddingHorizontal: 14, paddingVertical: 10, borderRadius: Radius.lg, backgroundColor: Colors.blueSubtle, borderWidth: 1.5, borderColor: Colors.blue + '30', minWidth: 108 },
  serviceChipSel:    { backgroundColor: Colors.blue, borderColor: Colors.blue },
  serviceChipTop:    { flexDirection: 'row', alignItems: 'center', gap: 6 },
  serviceChipLabel:  { fontSize: 13, fontWeight: '600', color: Colors.blue },
  serviceChipLabelSel: { color: Colors.white },
  serviceChipPrice:  { fontSize: 11, fontWeight: '600', color: Colors.blue, opacity: 0.7, marginTop: 3 },
  serviceChipPriceSel: { color: Colors.white, opacity: 0.85 },

  // ── Barber columns ──────────────────────────────────────────────
  barbersSection: {
    paddingTop: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  barberRow: {
    // alignItems: 'flex-start' so taller (expanded) columns don't stretch shorter ones
    alignItems: 'flex-start',
    paddingRight: Spacing.lg,
    gap: 10,
  },
  barberColumn: {
    width: COLUMN_W,
    alignItems: 'center',
  },
  barberAvatarWrap: { alignItems: 'center', width: COLUMN_W },
  barberCircle: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2.5,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  barberCircleSel:   { borderColor: Colors.blue },
  barberCircleBooked:{ borderColor: Colors.blue },
  barberCircleImg:   { width: '100%', height: '100%' },
  barberCheck: {
    position: 'absolute', bottom: 1, right: 1,
    width: 19, height: 19, borderRadius: 10,
    backgroundColor: Colors.blue,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: Colors.white,
  },
  barberName:    { fontSize: 11, fontWeight: '600', color: Colors.textSecondary, marginTop: 7, textAlign: 'center', lineHeight: 14 },
  barberNameSel: { color: Colors.blue },
  barberStarRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4 },
  barberStarText:{ fontSize: 11, fontWeight: '700', color: Colors.textMuted },

  // ── Slot column (narrow, under the avatar) ──────────────────────
  slotColumn: {
    width: COLUMN_W,
    maxHeight: 320,
    marginTop: 10,
  },
  slotLoading:  { paddingVertical: 14, alignItems: 'center' },
  noSlotsSmall: { fontSize: 10, color: Colors.textMuted, textAlign: 'center', marginTop: 8 },

  // Base chip
  slotChip: {
    width: COLUMN_W,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 12,
    backgroundColor: Colors.surface0,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    marginBottom: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  // Selected
  slotChipSel: {
    backgroundColor: Colors.blue,
    borderColor: Colors.blue,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  // Booked
  slotChipBooked: {
    backgroundColor: Colors.surface1,
    borderColor: Colors.borderSubtle,
    borderStyle: 'dashed',
    opacity: 0.5,
  },

  // Time text — two-line layout
  slotMain:       { fontSize: 14, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.3 },
  slotMainSel:    { color: Colors.white },
  slotMainBooked: { fontSize: 14, fontWeight: '700', color: Colors.textMuted, textDecorationLine: 'line-through', letterSpacing: -0.3 },
  slotPeriod:     { fontSize: 9, fontWeight: '700', color: Colors.textMuted, letterSpacing: 0.5, marginTop: 1 },
  slotPeriodSel:  { color: 'rgba(255,255,255,0.7)' },
  slotPeriodBooked: { fontSize: 9, fontWeight: '600', color: Colors.textMuted, marginTop: 1, opacity: 0.6 },

  // Selected checkmark dot
  slotCheckDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },

  tapHint: { fontSize: 10, color: Colors.textMuted, textAlign: 'center', marginTop: 10, letterSpacing: 0.2 },

  // ── Reviews ─────────────────────────────────────────────────────
  reviewsSection: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  reviewCard:    { backgroundColor: Colors.surface0, borderRadius: Radius.lg, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: Colors.border },
  reviewTop:     { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  reviewStars:   { flexDirection: 'row', gap: 2 },
  reviewBarber:  { fontSize: 11, fontWeight: '600', color: Colors.textMuted, flex: 1 },
  reviewDate:    { fontSize: 11, color: Colors.textMuted },
  reviewComment: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18 },

  // ── Confirm bar ─────────────────────────────────────────────────
  confirmBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: Colors.surface0,
    borderTopWidth: 1, borderTopColor: Colors.border,
    paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg,
    flexDirection: 'row', alignItems: 'center', gap: Spacing.lg,
  },
  confirmInfo:    { flex: 1 },
  confirmName:    { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  confirmMeta:    { fontSize: 12, color: Colors.textMuted, fontWeight: '500', marginTop: 2 },
  confirmPrice:   { fontSize: 13, fontWeight: '700', color: Colors.blue, marginTop: 3 },
  confirmBtn:     { backgroundColor: Colors.blue, borderRadius: Radius.md, paddingHorizontal: Spacing.xxl, paddingVertical: 14 },
  confirmBtnText: { fontSize: 15, fontWeight: '800', color: Colors.white, letterSpacing: 0.3 },
})
