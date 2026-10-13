import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated, Easing, Platform, RefreshControl, ScrollView,
  StatusBar, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import MapView, { Callout, Marker, PROVIDER_DEFAULT } from 'react-native-maps'
import type { MapMarker } from 'react-native-maps'
import { getShopById, getShopsWithDistances } from '../data/shops'
import type { ShopWithDistance } from '../data/shops'
import { useShops } from '../context/ShopsContext'
import { useGender } from '../context/GenderContext'
import { useQueue } from '../context/QueueContext'
import { useLocation } from '../context/LocationContext'
import QueueBadge from '../components/QueueBadge'
import { useI18n } from '../context/I18nContext'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'

const CustomMarker = React.memo(function CustomMarker({ name, isOpen, isSelected }: { name: string; isOpen: boolean; isSelected: boolean }) {
  const scaleAnim = useRef(new Animated.Value(isSelected ? 1.18 : 1)).current

  useEffect(() => {
    Animated.spring(scaleAnim, {
      toValue: isSelected ? 1.2 : 1,
      useNativeDriver: true, damping: 14, stiffness: 220,
    } as any).start()
  }, [isSelected])

  const bg = isSelected ? Colors.blue : isOpen ? '#16A34A' : '#6B7280'

  return (
    <Animated.View style={[styles.markerWrap, { transform: [{ scale: scaleAnim }] }]}>
      <View style={[styles.markerBubble, { backgroundColor: bg }]}>
        <Text style={styles.markerInitial}>{name[0]?.toUpperCase() ?? '?'}</Text>
      </View>
      <View style={[styles.markerTail, { borderTopColor: bg }]} />
    </Animated.View>
  )
})

export default function MapScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const { gender } = useGender()
  const { queueMap, startPolling, stopPolling } = useQueue()
  const { location: ctxLocation, loading: locationLoading, refresh: refreshLocation } = useLocation()
  const insets = useSafeAreaInsets()
  const { shops: liveShops, refresh: refreshShops } = useShops()
  const { t } = useI18n()

  useFocusEffect(useCallback(() => {
    startPolling()
    return () => stopPolling()
  }, [startPolling, stopPolling]))

  const shops = useMemo(
    () => getShopsWithDistances(gender, ctxLocation?.latitude, ctxLocation?.longitude, liveShops),
    [gender, ctxLocation?.latitude, ctxLocation?.longitude, liveShops],
  )
  const headerSubtitle = locationLoading
    ? t('findingNearbyShops')
    : ctxLocation
      ? t('locationsNear', { n: String(shops.length), area: ctxLocation.shortLabel })
      : t('locationsCount', { n: String(shops.length) })

  const mapRef         = useRef<MapView>(null)
  const markerRefs     = useRef<Record<string, MapMarker | null>>({})
  const calloutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeAnim       = useRef(new Animated.Value(0)).current

  useEffect(() => {
    return () => {
      if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current)
    }
  }, [])

  const [refreshing, setRefreshing] = useState(false)
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null)

  const userLocation = ctxLocation
    ? { latitude: ctxLocation.latitude, longitude: ctxLocation.longitude }
    : null

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1, duration: 380,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      useNativeDriver: true,
    }).start()

    if (userLocation) {
      mapRef.current?.animateToRegion(
        { ...userLocation, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 600,
      )
    }
  }, [userLocation?.latitude, userLocation?.longitude])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all([refreshLocation(), refreshShops()])
    setRefreshing(false)
  }, [refreshLocation, refreshShops])

  const initialRegion = useMemo(() => ({
    latitude:  userLocation?.latitude  ?? 30.0498,
    longitude: userLocation?.longitude ?? 31.2310,
    latitudeDelta:  0.03,
    longitudeDelta: 0.03,
  }), [])

  const handleLocateMe = () => {
    if (userLocation) {
      mapRef.current?.animateToRegion(
        { ...userLocation, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 600,
      )
    } else {
      refreshLocation()
    }
  }

  const handleRowPress = (shopId: string, lat?: number, lng?: number) => {
    setSelectedShopId(shopId)
    if (lat && lng) {
      mapRef.current?.animateToRegion(
        { latitude: lat, longitude: lng, latitudeDelta: 0.014, longitudeDelta: 0.014 }, 500,
      )
      if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current)
      calloutTimerRef.current = setTimeout(() => markerRefs.current[shopId]?.showCallout(), 560)
    }
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={HEADER_BG} />

      {/* ── Header ────────────────────────────────────────────── */}
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View style={styles.headerLeft}>
          <View style={styles.headerIconWrap}>
            <Ionicons name="map" size={18} color="rgba(255,255,255,0.85)" />
          </View>
          <View>
            <Text style={styles.headerTitle}>{t('nearbyShops')}</Text>
            <Text style={styles.headerSub}>{headerSubtitle}</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.locateBtn} onPress={handleLocateMe} activeOpacity={0.8}>
          <Ionicons name="locate" size={19} color={Colors.white} />
        </TouchableOpacity>
      </View>

      {/* ── Map ───────────────────────────────────────────────── */}
      <Animated.View style={[styles.mapContainer, { opacity: fadeAnim }]}>
        <MapView
          ref={mapRef}
          style={styles.map}
          provider={PROVIDER_DEFAULT}
          initialRegion={initialRegion}
          showsUserLocation
          showsMyLocationButton={false}
          showsCompass={false}
          mapPadding={{ top: 8, right: 8, bottom: 8, left: 8 }}
        >
          {shops.map((s) =>
            s.latitude && s.longitude ? (
              <Marker
                key={s.id}
                ref={(r) => { markerRefs.current[s.id] = r }}
                coordinate={{ latitude: s.latitude, longitude: s.longitude }}
                tracksViewChanges={false}
                onPress={() => setSelectedShopId(s.id)}
              >
                <CustomMarker
                  name={s.name}
                  isOpen={s.isOpen}
                  isSelected={selectedShopId === s.id}
                />
                <Callout
                  onPress={() => navigation.navigate('Booking', { shop: (getShopById(s.id) ?? s) as ShopWithDistance })}
                  tooltip
                >
                  <View style={styles.callout}>
                    <View style={styles.calloutHeaderRow}>
                      <View style={[styles.calloutStatusDot, { backgroundColor: s.isOpen ? '#4ade80' : '#6B7280' }]} />
                      <Text style={[styles.calloutStatusText, { color: s.isOpen ? '#4ade80' : '#9CA3AF' }]}>
                        {s.isOpen ? t('openNowCallout') : t('closed')}
                      </Text>
                      {Number.isFinite(s.distanceKm) ? (
                        <Text style={styles.calloutDist}>{s.distance}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.calloutName} numberOfLines={1}>{s.name}</Text>
                    <Text style={styles.calloutMeta}>{s.location}</Text>
                    <View style={styles.calloutRatingRow}>
                      <Ionicons name="star" size={11} color="#FBBF24" />
                      <Text style={styles.calloutRating}>{s.rating}</Text>
                      <Text style={styles.calloutReviews}>· {s.reviewCount} {t('reviewsSuffix')}</Text>
                    </View>
                    <View style={styles.calloutBtn}>
                      <Ionicons name="calendar-outline" size={12} color="#fff" />
                      <Text style={styles.calloutBtnText}>{t('bookNow')}</Text>
                    </View>
                    <View style={styles.calloutArrow} />
                  </View>
                </Callout>
              </Marker>
            ) : null,
          )}
        </MapView>

        {/* Map legend */}
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Colors.blue }]} />
            <Text style={styles.legendText}>{t('mapSelected')}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#16A34A' }]} />
            <Text style={styles.legendText}>{t('open')}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#6B7280' }]} />
            <Text style={styles.legendText}>{t('closed')}</Text>
          </View>
        </View>
      </Animated.View>

      {/* ── Shop list ─────────────────────────────────────────── */}
      <ScrollView
        style={styles.list}
        contentContainerStyle={{ padding: Spacing.lg, paddingBottom: insets.bottom + 100 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing} onRefresh={onRefresh}
            tintColor={Colors.blue} colors={[Colors.blue]}
          />
        }
      >
        <Text style={styles.listTitle}>{t('allLocations')}</Text>
        {shops.map((s) => {
          const q = queueMap[s.id]
          const isSelected = selectedShopId === s.id

          return (
            <TouchableOpacity
              key={s.id}
              style={[styles.shopRow, isSelected && styles.shopRowSelected]}
              onPress={() => handleRowPress(s.id, s.latitude, s.longitude)}
              activeOpacity={0.84}
            >
              {/* Shop image thumbnail */}
              <View style={styles.shopThumbWrap}>
                <Image
                  source={{ uri: s.image }}
                  style={styles.shopThumb}
                  contentFit="cover"
                  transition={200}
                  cachePolicy="memory-disk"
                />
                <View style={[styles.shopThumbStatus, { backgroundColor: s.isOpen ? '#16A34A' : '#6B7280' }]} />
              </View>

              {/* Info */}
              <View style={{ flex: 1 }}>
                <Text style={[styles.shopName, isSelected && styles.shopNameSelected]} numberOfLines={1}>
                  {s.name}
                </Text>
                <Text style={styles.shopMeta} numberOfLines={1}>
                  {s.location}{Number.isFinite(s.distanceKm) ? ` · ${s.distance}` : ''}
                </Text>
                <View style={styles.shopRatingRow}>
                  <Ionicons name="star" size={10} color="#FBBF24" />
                  <Text style={styles.shopRating}>{s.rating}</Text>
                  <Text style={styles.shopReviews}>({s.reviewCount})</Text>
                </View>
              </View>

              <View style={styles.shopRowRight}>
                <QueueBadge count={q?.count ?? 0} waitMin={q?.avgWaitMin ?? 0} size="sm" />
                <TouchableOpacity
                  onPress={() => navigation.navigate('Booking', { shop: (getShopById(s.id) ?? s) as ShopWithDistance })}
                  activeOpacity={0.72}
                  style={styles.bookBtn}
                >
                  <Text style={styles.bookBtnText}>{t('bookShort')}</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Header ────────────────────────────────────────────────────
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl,
    backgroundColor: HEADER_BG,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIconWrap: {
    width: 38, height: 38, borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: Colors.white, letterSpacing: -0.2 },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.5)', marginTop: 1 },
  locateBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },

  // ── Map ───────────────────────────────────────────────────────
  mapContainer: {
    height: 270,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 8,
  },
  map: { flex: 1 },

  // Custom marker
  markerWrap: { alignItems: 'center' },
  markerBubble: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3, shadowRadius: 6,
    elevation: 6,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)',
  },
  markerInitial: { fontSize: 14, fontWeight: '800', color: '#fff' },
  markerTail: {
    width: 0, height: 0,
    borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 8,
    borderLeftColor: 'transparent', borderRightColor: 'transparent',
    marginTop: -1,
  },

  // Map legend
  legend: {
    position: 'absolute', bottom: 10, right: 10,
    flexDirection: 'row', gap: 8,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: Radius.full,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1, shadowRadius: 4, elevation: 3,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 10, fontWeight: '600', color: '#1F2937' },

  // Callout
  callout: {
    width: 220, backgroundColor: '#0C1A3E',
    borderRadius: 18, padding: 14,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3, shadowRadius: 16, elevation: 14,
  },
  calloutHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 },
  calloutStatusDot: { width: 7, height: 7, borderRadius: 4 },
  calloutStatusText: { fontSize: 11, fontWeight: '700', flex: 1 },
  calloutDist: { fontSize: 11, color: 'rgba(255,255,255,0.4)', fontWeight: '500' },
  calloutName: { fontSize: 16, fontWeight: '800', color: '#fff', letterSpacing: -0.3, marginBottom: 2 },
  calloutMeta: { fontSize: 12, color: 'rgba(255,255,255,0.4)', marginBottom: 6 },
  calloutRatingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 12 },
  calloutRating: { fontSize: 12, fontWeight: '700', color: '#FBBF24' },
  calloutReviews: { fontSize: 11, color: 'rgba(255,255,255,0.35)' },
  calloutBtn: {
    backgroundColor: Colors.blue, borderRadius: 10,
    paddingVertical: 9, paddingHorizontal: 14,
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 6,
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4, shadowRadius: 6, elevation: 4,
  },
  calloutBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  calloutArrow: {
    position: 'absolute', bottom: -10, left: '50%' as any,
    marginLeft: -9, width: 0, height: 0,
    borderLeftWidth: 9, borderRightWidth: 9, borderTopWidth: 10,
    borderLeftColor: 'transparent', borderRightColor: 'transparent',
    borderTopColor: '#0C1A3E',
  },

  // ── Shop list ─────────────────────────────────────────────────
  list: { flex: 1 },
  listTitle: {
    fontSize: 16, fontWeight: '800', color: Colors.textPrimary,
    letterSpacing: -0.3, marginBottom: 12,
  },
  shopRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1, borderColor: Colors.border,
    padding: 12, marginBottom: 10,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05, shadowRadius: 6, elevation: 2,
  },
  shopRowSelected: {
    borderColor: Colors.blue + '60',
    backgroundColor: Colors.blueSoft,
    shadowColor: Colors.blue,
    shadowOpacity: 0.12,
  },
  shopThumbWrap: { position: 'relative' },
  shopThumb: { width: 52, height: 52, borderRadius: 14 },
  shopThumbStatus: {
    position: 'absolute', bottom: 2, right: 2,
    width: 10, height: 10, borderRadius: 5,
    borderWidth: 1.5, borderColor: Colors.surface0,
  },
  shopName: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2 },
  shopNameSelected: { color: Colors.blue },
  shopMeta: { fontSize: 12, color: Colors.textMuted, marginBottom: 4 },
  shopRatingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  shopRating: { fontSize: 12, fontWeight: '700', color: '#FBBF24' },
  shopReviews: { fontSize: 11, color: Colors.textMuted },
  shopRowRight: { alignItems: 'flex-end', gap: 8 },
  bookBtn: {
    backgroundColor: Colors.blue,
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: Radius.full,
  },
  bookBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
})
