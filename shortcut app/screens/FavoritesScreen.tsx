import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Animated,
  Dimensions,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { FlashList } from '@shopify/flash-list'
import { Image } from 'expo-image'
import Svg, { Circle, Defs, LinearGradient, Stop, Rect } from 'react-native-svg'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getShopById, getShopsWithDistances } from '../data/shops'
import { useFavorites } from '../context/FavoritesContext'
import { useGender } from '../context/GenderContext'
import { useQueue } from '../context/QueueContext'
import { useLocation } from '../context/LocationContext'
import { useShops } from '../context/ShopsContext'
import { useI18n } from '../context/I18nContext'
import QueueBadge from '../components/QueueBadge'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')
const IMG_H = 132

function FadeInItem({ index, children }: { index: number; children: React.ReactNode }) {
  const anim = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1, duration: 300, delay: index * 55,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      useNativeDriver: true,
    }).start()
  }, [])
  return (
    <Animated.View style={{
      opacity: anim,
      transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
    }}>
      {children}
    </Animated.View>
  )
}

export default function FavoritesScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const { favoriteIds, toggleFavorite } = useFavorites()
  const { gender } = useGender()
  const { queueMap } = useQueue()
  const { location } = useLocation()
  const { shops: liveShops } = useShops()
  const insets = useSafeAreaInsets()
  const { t } = useI18n()

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-18)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const favorites = useMemo(() => {
    const all = getShopsWithDistances(gender, location?.latitude, location?.longitude, liveShops)
    return all.filter((s) => favoriteIds.has(s.id))
  }, [favoriteIds, gender, location?.latitude, location?.longitude, liveShops])

  const renderItem = useCallback(({ item, index }: { item: any; index: number }) => {
    const q = queueMap[item.id]
    const gradId = `fg_${item.id}`
    return (
      <FadeInItem index={index}>
        <TouchableOpacity
          style={styles.card}
          onPress={() => navigation.navigate('Booking', { shop: getShopById(item.id) ?? item })}
          activeOpacity={0.92}
        >
          <View style={styles.imageWrap}>
            <Image source={{ uri: item.image }} style={styles.image} contentFit="cover" transition={200} cachePolicy="memory-disk" />
            <Svg style={StyleSheet.absoluteFill} width={SW} height={IMG_H} preserveAspectRatio="none">
              <Defs>
                <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0.3" stopColor="black" stopOpacity="0" />
                  <Stop offset="1" stopColor="black" stopOpacity="0.74" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width={SW} height={IMG_H} fill={`url(#${gradId})`} />
            </Svg>
            <View style={[styles.statusBadge, item.isOpen ? styles.openBg : styles.closedBg]}>
              <View style={[styles.statusDot, { backgroundColor: item.isOpen ? '#4ade80' : 'rgba(255,255,255,0.45)' }]} />
              <Text style={styles.statusText}>{item.isOpen ? t('open') : t('closed')}</Text>
            </View>
            <View style={styles.ratingPill}>
              <Ionicons name="star" size={10} color="#f59e0b" />
              <Text style={styles.ratingText}>{item.rating}</Text>
            </View>
          </View>
          <View style={styles.cardBody}>
            <View style={{ flex: 1 }}>
              <Text style={styles.shopName}>{item.name}</Text>
              <View style={styles.metaRow}>
                <Ionicons name="location-sharp" size={11} color={Colors.blue} />
                <Text style={styles.meta}>
                  {item.location}
                  {Number.isFinite(item.distanceKm) ? ` · ${item.distance}` : ''}
                </Text>
              </View>
              <View style={{ marginTop: 6 }}>
                <QueueBadge count={q?.count ?? 0} waitMin={q?.avgWaitMin ?? 0} size="sm" />
              </View>
            </View>
            <TouchableOpacity
              onPress={() => toggleFavorite(item.id)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.heartBtn}
            >
              <Ionicons name="heart" size={20} color={Colors.error} />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </FadeInItem>
    )
  }, [queueMap, navigation, toggleFavorite])

  return (
    <View style={styles.root}>
      {/* ── Premium dark header ── */}
      <Animated.View
        style={[
          styles.header,
          { paddingTop: insets.top + 20 },
          { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
        ]}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={SW} height={160}>
            <Circle cx={SW + 12} cy={-16} r={160} fill="rgba(255,255,255,0.034)" />
            <Circle cx={-16} cy={160} r={130} fill="rgba(255,255,255,0.025)" />
            <Circle cx={SW * 0.55} cy={70} r={200} fill="rgba(59,130,246,0.068)" />
          </Svg>
        </View>

        <Text style={styles.eyebrow}>SHORTCUT</Text>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>{t('favoritesTitle')}</Text>
            <Text style={styles.subtitle}>
              {favorites.length === 0
                ? t('yourFavSub')
                : favorites.length === 1
                  ? t('savedCountSingle', { n: '1' })
                  : t('savedCountMulti', { n: String(favorites.length) })}
            </Text>
          </View>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{favorites.length}</Text>
          </View>
        </View>
      </Animated.View>

      {/* ── List ── */}
      <FlashList
        data={favorites}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 90 }]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <View style={styles.emptyIcon}>
              <Ionicons name="heart-outline" size={32} color={Colors.blue} />
            </View>
            <Text style={styles.emptyTitle}>{t('noSavedPlacesYet')}</Text>
            <Text style={styles.emptyText}>{t('tapHeartToSave')}</Text>
          </View>
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  // ── Header ────────────────────────────────────────────────────
  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: Spacing.xl,
    paddingBottom: 24,
    overflow: 'hidden',
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.8,
    color: 'rgba(255,255,255,0.32)',
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.52)',
    marginTop: 3,
  },
  countBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  countBadgeText: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.white,
  },

  // ── Cards ─────────────────────────────────────────────────────
  list: { padding: Spacing.lg },
  card: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 5,
  },
  imageWrap: { position: 'relative', height: IMG_H },
  image: { width: '100%', height: IMG_H },
  statusBadge: {
    position: 'absolute', top: 10, left: 10,
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: Radius.full, gap: 4,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)',
  },
  openBg: { backgroundColor: 'rgba(22,163,74,0.88)' },
  closedBg: { backgroundColor: 'rgba(10,10,12,0.72)' },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  statusText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  ratingPill: {
    position: 'absolute', bottom: 10, right: 10,
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 7, paddingVertical: 4,
    borderRadius: Radius.md, gap: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)',
  },
  ratingText: { fontSize: 11, fontWeight: '800', color: '#fef3c7' },
  cardBody: { padding: 14, flexDirection: 'row', alignItems: 'flex-start' },
  shopName: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: 12, color: Colors.textMuted, fontWeight: '500' },
  heartBtn: { padding: 4, marginLeft: 8 },

  // ── Empty ─────────────────────────────────────────────────────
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
})
