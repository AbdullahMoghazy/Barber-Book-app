import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { Image } from 'expo-image'
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop, Rect } from 'react-native-svg'

// Stagger-fade each item in the shop list as it mounts.
// Memoized with a custom comparator so the Animated.Value is never
// re-created when the parent re-renders with an unchanged index.
const FadeInItem = React.memo(
  function FadeInItem({ index, children }: { index: number; children: React.ReactNode }) {
    const anim = useRef(new Animated.Value(0)).current
    useEffect(() => {
      Animated.timing(anim, {
        toValue: 1,
        duration: 280,
        delay: Math.min(index, 8) * 45,
        easing: Easing.bezier(0.23, 1, 0.32, 1),
        useNativeDriver: true,
      }).start()
    }, [])
    return (
      <Animated.View style={{
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
      }}>
        {children}
      </Animated.View>
    )
  },
)
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { filterShops, getShopsWithDistances } from '../data/shops'
import type { ShopWithDistance } from '../data/shops'
import { useShops } from '../context/ShopsContext'
import { getCategoriesForGender } from '../data/services'
import { useFavorites } from '../context/FavoritesContext'
import { useGender } from '../context/GenderContext'
import { useQueue } from '../context/QueueContext'
import { useBooking } from '../context/BookingContext'
import { useLocation } from '../context/LocationContext'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import ShopCard from '../components/ShopCard'
import PressableScale from '../components/PressableScale'
import QueueCard from '../components/QueueCard'
import ReservationCard from '../components/ReservationCard'
import QueueBadge from '../components/QueueBadge'
import { ShopCardSkeleton } from '../components/Skeleton'
import { canSelfCancelBooking, isUpcomingBooking } from '../lib/bookingState'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')

export default function HomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const { t } = useI18n()
  const { isFavorite, toggleFavorite, favoriteIds } = useFavorites()
  const { gender } = useGender()
  const { activeQueue, queueMap, startPolling, stopPolling } = useQueue()
  const { bookings, syncError, refreshBookings } = useBooking()
  const [reservationIndex, setReservationIndex] = useState(0)
  const { location, loading: locationLoading } = useLocation()
  const { user, isSignedIn } = useAuth()
  const { shops: liveShops, refresh: refreshShops, loading: shopsLoading } = useShops()

  useFocusEffect(useCallback(() => {
    startPolling()
    return () => stopPolling()
  }, [startPolling, stopPolling]))

  const requireAuth = useCallback((action: () => void) => {
    if (!isSignedIn) {
      Alert.alert(t('signInRequired'), t('signInRequiredMsg'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('signIn'), onPress: () => navigation.navigate('Login') },
      ])
      return
    }
    action()
  }, [isSignedIn, navigation, t])

  const handleBookShop  = useCallback((shop: ShopWithDistance) =>
    requireAuth(() => navigation.navigate('Booking', { shop })), [requireAuth, navigation])

  const handleJoinQueue = useCallback(() =>
    navigation.navigate('WalkIn'), [navigation])
  const insets = useSafeAreaInsets()

  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('all')
  const [refreshing, setRefreshing] = useState(false)

  const fadeAnim    = useRef(new Animated.Value(0)).current
  const slideAnim   = useRef(new Animated.Value(-20)).current
  const cardAnim      = useRef(new Animated.Value(0)).current
  const sectionAnims  = useRef([0, 1, 2].map(() => new Animated.Value(0))).current
  const pulseAnim     = useRef(new Animated.Value(1)).current
  const pulseCountRef = useRef(0)

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1, duration: 400,
        easing: Easing.bezier(0.23, 1, 0.32, 1),
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0, useNativeDriver: true,
        damping: 22, stiffness: 280, mass: 0.9,
      }),
      Animated.spring(cardAnim, {
        toValue: 1, useNativeDriver: true,
        damping: 20, stiffness: 260, mass: 1,
        delay: 120,
      } as any),
    ]).start()
  }, [])

  useEffect(() => {
    Animated.stagger(90, sectionAnims.map(v =>
      Animated.spring(v, { toValue: 1, useNativeDriver: true, damping: 22, stiffness: 260, mass: 0.9 } as any),
    )).start()
  }, [])

  useEffect(() => {
    pulseCountRef.current = 0
    const runOnce = () => {
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.15, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (!finished) return
        pulseCountRef.current += 1
        if (pulseCountRef.current < 3) runOnce()
      })
    }
    runOnce()
  }, [])

  const secStyle = (idx: number) => ({
    opacity: sectionAnims[idx],
    transform: [{ translateY: sectionAnims[idx].interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
  })

  const isMale = gender === 'male'
  const categories = useMemo(() => {
    const genderKey = isMale ? 'male' : 'female'
    return [{ id: 'all', label: t('all') }, ...getCategoriesForGender(genderKey)]
  }, [isMale])

  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    const period = hour < 12 ? t('greetingMorning') : hour < 17 ? t('greetingAfternoon') : t('greetingEvening')
    const firstName = user?.name?.split(' ')[0]
    return firstName ? `${period}, ${firstName}` : period
  }, [user?.name, t])
  const allShops = useMemo(
    () => getShopsWithDistances(gender, location?.latitude, location?.longitude, liveShops),
    [gender, location?.latitude, location?.longitude, liveShops],
  )
  const _td = new Date()
  const TODAY_KEY = `${_td.getFullYear()}-${String(_td.getMonth() + 1).padStart(2, '0')}-${String(_td.getDate()).padStart(2, '0')}`
  const upcomingBookings = useMemo(() =>
    bookings.filter(b => isUpcomingBooking(b, TODAY_KEY))
      .sort((a, b) => {
        const td = a.dateKey.localeCompare(b.dateKey)
        return td !== 0 ? td : a.time.localeCompare(b.time)
      }),
  [bookings, TODAY_KEY])

  const queueCount = activeQueue ? queueMap[activeQueue.shopId]?.count ?? 0 : 0

  const data = useMemo(() => {
    let shops = filterShops(allShops, query)
    if (activeCategory !== 'all') {
      shops = shops.filter((s) =>
        s.serviceCatalog.some((svc) => svc.category === activeCategory),
      )
    }
    return shops
  }, [allShops, query, activeCategory])

  const trending = useMemo(
    () => allShops.filter((s) => s.rating >= 4.7 && s.isOpen).slice(0, 4),
    [allShops],
  )

  const fastestAvail = useMemo(
    () =>
      [...allShops]
        .filter((s) => s.isOpen)
        .sort((a, b) => (queueMap[a.id]?.count ?? 99) - (queueMap[b.id]?.count ?? 99))[0],
    [allShops, queueMap],
  )

  const renderShopItem = useCallback(
    ({ item, index }: { item: ShopWithDistance; index: number }) => {
      const q = queueMap[item.id]
      const wrapped = (
        <ShopCard
          shop={item}
          isFavorite={isFavorite(item.id)}
          onPress={() => handleBookShop(item)}
          onFavorite={() => toggleFavorite(item.id)}
          queueCount={q?.count ?? 0}
          queueWaitMin={q?.avgWaitMin ?? 0}
        />
      )
      if (index < 12) {
        return <FadeInItem index={index}>{wrapped}</FadeInItem>
      }
      return wrapped
    },
    [isFavorite, toggleFavorite, navigation, queueMap],
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refreshShops()
    setRefreshing(false)
  }, [refreshShops])

  const handleViewQueue = useCallback(() => {
    if (!activeQueue) return
    navigation.navigate('ShopQueue', { shopId: activeQueue.shopId, shopName: activeQueue.shopName })
  }, [activeQueue, navigation])

  const ListHeader = useMemo(() => (
    <View>
      <Animated.View style={{
        opacity: cardAnim,
        transform: [
          { translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
          { scale:      cardAnim.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
        ],
      }}>
        {upcomingBookings.length > 0 && (
          <>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              style={{ marginHorizontal: -Spacing.lg }}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / SW)
                setReservationIndex(Math.min(idx, upcomingBookings.length - 1))
              }}
            >
              {upcomingBookings.map((booking) => (
                <View key={booking.id} style={{ width: SW, paddingHorizontal: Spacing.lg }}>
                  <ReservationCard
                    reservation={{
                      serviceLabel: booking.serviceLabel || booking.serviceLabels?.join(', ') || 'Booking',
                      shopName:     booking.shopName,
                      time:         `${booking.dateKey}  ·  ${booking.time}`,
                      barberName:   booking.barberName,
                      status:       'confirmed',
                    }}
                    onPress={() => {
                      if (canSelfCancelBooking(booking)) {
                        navigation.navigate('Cancellation', { bookingId: booking.id })
                        return
                      }
                      Alert.alert(t('supportRequired'), t('paidCancelMsg'))
                    }}
                  />
                </View>
              ))}
            </ScrollView>
            {upcomingBookings.length > 1 && (
              <View style={styles.swipeDots}>
                {upcomingBookings.map((_, i) => (
                  <View key={i} style={[styles.swipeDot, i === reservationIndex && styles.swipeDotActive]} />
                ))}
              </View>
            )}
          </>
        )}
      </Animated.View>
      {activeQueue && (
        <QueueCard
          activeQueue={{
            shopId: activeQueue.shopId,
            shopName: activeQueue.shopName,
            position: activeQueue.position,
            status: activeQueue.status,
            estimatedWaitMin: queueMap[activeQueue.shopId]?.avgWaitMin ?? 0,
          }}
          currentQueueCount={queueCount}
          onJoinPress={handleJoinQueue}
          onViewPress={handleViewQueue}
        />
      )}

      {syncError && (
        <TouchableOpacity style={styles.syncErrorBanner} onPress={refreshBookings} activeOpacity={0.8}>
          <Ionicons name="cloud-offline-outline" size={14} color="#D97706" />
          <Text style={styles.syncErrorText}>{t('syncErrorMsg')}</Text>
        </TouchableOpacity>
      )}

      {fastestAvail && (
        <Animated.View style={secStyle(0)}>
          <View style={styles.section}>
            <View style={styles.sectionRow}>
              <View style={styles.sectionTitleRow}>
                <View style={styles.sectionAccent} />
                <Text style={styles.sectionTitle}>{t('fastestAvailable')}</Text>
              </View>
              <View style={styles.liveIndicator}>
                <Animated.View style={[styles.livePulse, { opacity: pulseAnim }]} />
                <View style={styles.liveDot} />
              </View>
            </View>
            <PressableScale
              style={styles.fastCard}
              onPress={() => handleBookShop(fastestAvail)}
              activeScale={0.97}
            >
              <View style={styles.fastAccentBar} />
              <View style={styles.fastLeft}>
                <View style={styles.flashIcon}>
                  <Ionicons name="flash" size={17} color={Colors.blue} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fastName}>{fastestAvail.name}</Text>
                  <Text style={styles.fastMeta}>
                    {fastestAvail.location}
                    {Number.isFinite(fastestAvail.distanceKm) ? ` · ${fastestAvail.distance}` : ''}
                  </Text>
                </View>
              </View>
              <View style={styles.fastRight}>
                <QueueBadge count={queueMap[fastestAvail.id]?.count ?? 0} waitMin={queueMap[fastestAvail.id]?.avgWaitMin ?? 0} />
                <Ionicons name="chevron-forward" size={14} color={Colors.textMuted} />
              </View>
            </PressableScale>
          </View>
        </Animated.View>
      )}

      {!query && trending.length > 0 && (
        <Animated.View style={secStyle(1)}>
          <View style={styles.section}>
            <View style={[styles.sectionRow, { marginBottom: Spacing.md }]}>
              <View style={styles.sectionTitleRow}>
                <View style={styles.sectionAccent} />
                <Text style={styles.sectionTitle}>{t('topRated')}</Text>
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }}>
              {trending.map((s) => (
                <PressableScale
                  key={s.id}
                  style={styles.trendCard}
                  onPress={() => handleBookShop(s)}
                  activeScale={0.95}
                >
                  {/* Shop image with gradient overlay */}
                  <View style={styles.trendImgWrap}>
                    <Image
                      source={{ uri: s.image }}
                      style={styles.trendImg}
                      contentFit="cover"
                      transition={200}
                      cachePolicy="memory-disk"
                    />
                    <Svg style={StyleSheet.absoluteFill} width={170} height={100} preserveAspectRatio="none">
                      <Defs>
                        <SvgGradient id={`tg_${s.id}`} x1="0" y1="0" x2="0" y2="1">
                          <Stop offset="0"   stopColor="#000" stopOpacity="0" />
                          <Stop offset="0.5" stopColor="#000" stopOpacity="0.25" />
                          <Stop offset="1"   stopColor="#000" stopOpacity="0.82" />
                        </SvgGradient>
                      </Defs>
                      <Rect x="0" y="0" width={170} height={100} fill={`url(#tg_${s.id})`} />
                    </Svg>
                    {/* Rating pill overlaid on image */}
                    <View style={styles.trendRatingPill}>
                      <Ionicons name="star" size={10} color="#FBBF24" />
                      <Text style={styles.trendRatingPillText}>{s.rating}</Text>
                    </View>
                    {/* Open badge */}
                    <View style={[styles.trendOpenBadge, { backgroundColor: s.isOpen ? 'rgba(22,163,74,0.88)' : 'rgba(10,10,12,0.72)' }]}>
                      <View style={[styles.trendOpenDot, { backgroundColor: s.isOpen ? '#4ade80' : 'rgba(255,255,255,0.45)' }]} />
                      <Text style={styles.trendOpenText}>{s.isOpen ? t('open') : t('closed')}</Text>
                    </View>
                  </View>

                  {/* Card body */}
                  <View style={styles.trendBody}>
                    <Text style={styles.trendName} numberOfLines={1}>{s.name}</Text>
                    {Number.isFinite(s.distanceKm) ? (
                      <View style={styles.trendDistRow}>
                        <Ionicons name="location-outline" size={10} color={Colors.textMuted} />
                        <Text style={styles.trendLocation}>{s.distance}</Text>
                      </View>
                    ) : null}
                    <View style={styles.trendFooter}>
                      <Text style={styles.trendBook}>{t('bookNow')}</Text>
                      <Ionicons name="arrow-forward-circle" size={18} color={Colors.blue} />
                    </View>
                  </View>
                </PressableScale>
              ))}
            </ScrollView>
          </View>
        </Animated.View>
      )}

      <Animated.View style={secStyle(2)}>
        <View style={[styles.sectionRow, { marginBottom: 4 }]}>
          <View style={styles.sectionTitleRow}>
            <View style={styles.sectionAccent} />
            <Text style={styles.sectionTitle}>{query.trim() ? `"${query.trim()}"` : t('nearYou')}</Text>
          </View>
          <Text style={styles.countText}>{data.length} {t('places')}</Text>
        </View>
      </Animated.View>
    </View>
  ), [
    upcomingBookings, activeQueue, queueCount, queueMap, fastestAvail, trending,
    query, data.length, syncError, sectionAnims, cardAnim, pulseAnim,
    handleJoinQueue, handleViewQueue, handleBookShop, refreshBookings,
    reservationIndex, navigation,
  ])

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={HEADER_BG} />

      {/* ── Premium dark header ── */}
      <Animated.View
        style={[
          styles.header,
          { paddingTop: insets.top + 16 },
          { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
        ]}
      >
        {/* Decorative orbs */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={SW} height={220}>
            <Circle cx={SW + 16} cy={-16} r={180} fill="rgba(255,255,255,0.034)" />
            <Circle cx={-24} cy={220} r={150} fill="rgba(255,255,255,0.026)" />
            <Circle cx={SW * 0.55} cy={100} r={240} fill="rgba(59,130,246,0.068)" />
          </Svg>
        </View>

        {/* Top row */}
        <View style={styles.topRow}>
          <View>
            <Text style={styles.headerEyebrow}>SHORTCUT</Text>
            <Text style={styles.greeting}>{greeting}</Text>
            <Text style={styles.brand}>{isMale ? t('findYourCut') : t('bookYourStyle')}</Text>
          </View>
          <View style={styles.topActions}>
            <TouchableOpacity style={styles.locationChip} activeOpacity={0.8}>
              <Ionicons name="location-sharp" size={12} color="rgba(255,255,255,0.8)" />
              <Text style={styles.locationChipText} numberOfLines={1}>
                {locationLoading ? t('detecting') : location?.shortLabel || t('locationOff')}
              </Text>
            </TouchableOpacity>
            <PressableScale style={styles.profileBtn} onPress={() => navigation.navigate('Profile')} activeScale={0.9}>
              <Ionicons name="person-circle-outline" size={28} color={Colors.white} />
            </PressableScale>
          </View>
        </View>

        {/* Glass search bar */}
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={16} color="rgba(255,255,255,0.5)" />
          <TextInput
            style={styles.searchInput}
            placeholder={isMale ? t('searchMale') : t('searchFemale')}
            placeholderTextColor="rgba(255,255,255,0.38)"
            value={query}
            onChangeText={(t) => { setQuery(t); setActiveCategory('all') }}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color="rgba(255,255,255,0.5)" />
            </TouchableOpacity>
          )}
        </View>

        {/* Category pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll} contentContainerStyle={styles.catContent}>
          {categories.map((cat) => {
            const active = activeCategory === cat.id
            return (
              <PressableScale
                key={cat.id}
                style={[styles.catPill, active && styles.catPillActive]}
                onPress={() => setActiveCategory(cat.id)}
                activeScale={0.93}
              >
                <Text style={[styles.catText, active && styles.catTextActive]}>{cat.label}</Text>
              </PressableScale>
            )
          })}
        </ScrollView>
      </Animated.View>

      {/* ── Content ──
          The outer View has HEADER_BG background so when the list bounces/pulls
          down on iOS, the overscroll area matches the header — no jarring gap. */}
      <View style={styles.listContainer}>
        {shopsLoading && liveShops.length === 0 ? (
          <ScrollView contentContainerStyle={styles.listPad}>
            {[1, 2, 3].map((i) => <ShopCardSkeleton key={i} />)}
          </ScrollView>
        ) : (
          <FlashList
            data={data}
            renderItem={renderShopItem}
            keyExtractor={(item) => item.id}
            extraData={favoriteIds}
            ListHeaderComponent={ListHeader}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.listPad, { paddingBottom: insets.bottom + 90 }]}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.white} colors={[Colors.blue]} />}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Ionicons name="search-outline" size={40} color={Colors.textMuted} />
                <Text style={styles.emptyTitle}>{t('noResults')}</Text>
                <Text style={styles.emptyText}>{t('noResultsSub')}</Text>
              </View>
            }
          />
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Header ────────────────────────────────────────────────────
  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: Spacing.xl,
    paddingBottom: 18,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 18,
  },
  headerEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.8,
    color: 'rgba(255,255,255,0.32)',
    marginBottom: 3,
  },
  greeting: {
    fontSize: 14,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.6)',
    marginBottom: 1,
  },
  brand: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.4,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingTop: 4,
  },
  locationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    maxWidth: 128,
  },
  locationChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.82)',
  },
  profileBtn: { padding: 2 },

  // Glass search
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    color: Colors.white,
    fontSize: 14,
    paddingVertical: 10,
  },

  // Category pills
  catScroll: { marginBottom: 0 },
  catContent: { paddingBottom: 2, gap: Spacing.sm },
  catPill: {
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  catPillActive: {
    backgroundColor: Colors.white,
    borderColor: Colors.white,
  },
  catText: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },
  catTextActive: { color: HEADER_BG },

  // ── Reservation swipe dots ────────────────────────────────────
  swipeDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: -4,
    marginBottom: Spacing.lg,
  },
  swipeDot: {
    width: 6, height: 6, borderRadius: 3,
    backgroundColor: Colors.border,
  },
  swipeDotActive: {
    width: 18, height: 6, borderRadius: 3,
    backgroundColor: Colors.blue,
  },

  // ── List content ──────────────────────────────────────────────
  listContainer: { flex: 1, backgroundColor: HEADER_BG },
  listPad: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, backgroundColor: Colors.bg },
  section: { marginBottom: Spacing.xxl },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.md },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionAccent: { width: 3, height: 17, borderRadius: 2, backgroundColor: Colors.blue },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.5 },
  liveIndicator: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  livePulse: { position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: Colors.success },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.success },
  countText: { fontSize: 13, color: Colors.textMuted, fontWeight: '500' },

  fastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    paddingLeft: Spacing.lg + 4,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'space-between',
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 3,
    overflow: 'hidden',
  },
  fastAccentBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, backgroundColor: Colors.blue },
  fastLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, flex: 1, marginRight: Spacing.md },
  fastRight: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  flashIcon: { width: 38, height: 38, borderRadius: Radius.md, backgroundColor: Colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  fastName: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  fastMeta: { fontSize: 12, color: Colors.textMuted, marginTop: 1 },

  trendCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    width: 170,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 4,
    overflow: 'hidden',
  },
  trendImgWrap: { width: 170, height: 100, position: 'relative' },
  trendImg: { width: 170, height: 100 },
  trendRatingPill: {
    position: 'absolute', bottom: 8, right: 8,
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 7, paddingVertical: 4,
    borderRadius: Radius.full,
  },
  trendRatingPillText: { fontSize: 11, fontWeight: '800', color: '#FEF3C7' },
  trendOpenBadge: {
    position: 'absolute', top: 8, left: 8,
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 7, paddingVertical: 4,
    borderRadius: Radius.full,
  },
  trendOpenDot: { width: 5, height: 5, borderRadius: 3 },
  trendOpenText: { fontSize: 9, fontWeight: '700', color: '#fff' },
  trendBody: { padding: 12, gap: 5 },
  trendName: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
  trendDistRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  trendLocation: { fontSize: 11, color: Colors.textMuted },
  trendFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  trendBook: { fontSize: 13, fontWeight: '700', color: Colors.blue },

  emptyWrap: { alignItems: 'center', paddingTop: 60, gap: 12 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: Colors.textSecondary },
  emptyText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center' },

  syncErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderRadius: Radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: '#F59E0B40',
  },
  syncErrorText: { fontSize: 13, fontWeight: '600', color: '#D97706', flex: 1 },
})
