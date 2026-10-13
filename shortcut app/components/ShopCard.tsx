import React, { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { Image } from 'expo-image'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg'
import type { ShopWithDistance } from '../data/shops'
import QueueBadge from './QueueBadge'
import { Colors, Radius, Spacing } from '../theme'

const { width: SW } = Dimensions.get('window')
const IMG_H = 190

interface ShopCardProps {
  shop: ShopWithDistance
  isFavorite: boolean
  onPress: () => void
  onFavorite: () => void
  queueCount?: number
  queueWaitMin?: number
}

function ShopCard({
  shop,
  isFavorite,
  onPress,
  onFavorite,
  queueCount = 0,
  queueWaitMin = 0,
}: ShopCardProps) {
  const scaleAnim = useRef(new Animated.Value(1)).current
  const [optimisticFavorite, setOptimisticFavorite] = useState(isFavorite)

  useEffect(() => {
    setOptimisticFavorite(isFavorite)
  }, [isFavorite])

  const onPressIn = () =>
    Animated.spring(scaleAnim, { toValue: 0.972, useNativeDriver: true, friction: 7, tension: 280 }).start()
  const onPressOut = () =>
    Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, friction: 6, tension: 180 }).start()
  const handleFavoritePress = useCallback(() => {
    setOptimisticFavorite((prev) => !prev)
    onFavorite()
  }, [onFavorite])
  const hasDistance = Number.isFinite(shop.distanceKm)

  const firstTwo = shop.serviceCatalog.slice(0, 2)
  const gradId = `cg_${shop.id}`

  return (
    <Animated.View style={[styles.wrapper, { transform: [{ scale: scaleAnim }] }]}>
      <TouchableOpacity
        style={styles.card}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        activeOpacity={1}
      >
        {/* ── Image with overlaid info ── */}
        <View style={styles.imageWrap}>
          <Image source={{ uri: shop.image }} style={styles.image} contentFit="cover" transition={200} cachePolicy="memory-disk" />

          {/* Gradient overlay via SVG */}
          <Svg
            style={StyleSheet.absoluteFill}
            width={SW}
            height={IMG_H}
            preserveAspectRatio="none"
          >
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2={IMG_H} gradientUnits="userSpaceOnUse">
                <Stop offset="0.2" stopColor="black" stopOpacity="0" />
                <Stop offset="0.62" stopColor="black" stopOpacity="0.18" />
                <Stop offset="1" stopColor="black" stopOpacity="0.78" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={SW} height={IMG_H} fill={`url(#${gradId})`} />
          </Svg>

          {/* Top row: status badge + favorite */}
          <View style={styles.imageTop}>
            <View style={[styles.statusBadge, shop.isOpen ? styles.openBg : styles.closedBg]}>
              <View style={[styles.statusDot, { backgroundColor: shop.isOpen ? '#4ade80' : 'rgba(255,255,255,0.45)' }]} />
              <Text style={styles.statusText}>{shop.isOpen ? 'Open' : 'Closed'}</Text>
            </View>
            <TouchableOpacity
              style={[styles.favBtn, optimisticFavorite && styles.favBtnActive]}
              onPress={handleFavoritePress}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons
                name={optimisticFavorite ? 'heart' : 'heart-outline'}
                size={16}
                color={optimisticFavorite ? '#ef4444' : Colors.white}
              />
            </TouchableOpacity>
          </View>

          {/* Bottom: name + rating overlaid on image */}
          <View style={styles.imageBottom}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.imageShopName} numberOfLines={1}>{shop.name}</Text>
              <View style={styles.imageLocationRow}>
                <Ionicons name="location-sharp" size={11} color="rgba(255,255,255,0.75)" />
                <Text style={styles.imageLocationText} numberOfLines={1}>{shop.location}</Text>
                {hasDistance ? (
                  <>
                    <Text style={styles.imageDot}>·</Text>
                    <Text style={styles.imageLocationText}>{shop.distance}</Text>
                  </>
                ) : null}
              </View>
            </View>
            <View style={styles.ratingPill}>
              <Ionicons name="star" size={11} color="#f59e0b" />
              <Text style={styles.ratingText}>{shop.rating}</Text>
            </View>
          </View>
        </View>

        {/* ── Body ── */}
        <View style={styles.body}>
          <View style={styles.bodyRow}>
            <QueueBadge count={queueCount} waitMin={queueWaitMin} size="sm" />
            <View style={styles.tagsRow}>
              {firstTwo.map((s) => (
                <View key={s.id} style={styles.tag}>
                  <Text style={styles.tagText}>{s.label}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.priceText}>from <Text style={styles.priceAmount}>{shop.priceRange}</Text> EGP</Text>
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  )
}

export default memo(ShopCard)

const styles = StyleSheet.create({
  wrapper: { marginBottom: 14 },
  card: {
    backgroundColor: Colors.surface0,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 5,
  },

  // ── Image area ──────────────────────────────────────────────
  imageWrap: { position: 'relative', height: IMG_H },
  image: { width: '100%', height: IMG_H },

  imageTop: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.full,
    gap: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  openBg: { backgroundColor: 'rgba(22,163,74,0.88)' },
  closedBg: { backgroundColor: 'rgba(10,10,12,0.72)' },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  statusText: { color: '#fff', fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },

  favBtn: {
    backgroundColor: 'rgba(0,0,0,0.32)',
    borderRadius: Radius.full,
    padding: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  favBtnActive: { backgroundColor: 'rgba(239,68,68,0.22)', borderColor: 'rgba(239,68,68,0.4)' },

  imageBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 14,
    paddingBottom: 13,
  },
  imageShopName: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.3,
    marginBottom: 3,
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  imageLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  imageLocationText: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.78)',
    fontWeight: '500',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  imageDot: { color: 'rgba(255,255,255,0.5)', fontSize: 11 },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.42)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: Radius.md,
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    marginBottom: 2,
  },
  ratingText: { fontSize: 12, fontWeight: '800', color: '#fef3c7' },

  // ── Body area ────────────────────────────────────────────────
  body: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
  },
  bodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  tagsRow: { flex: 1, flexDirection: 'row', gap: 5 },
  tag: {
    backgroundColor: Colors.surface1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tagText: { fontSize: 10, color: Colors.textSecondary, fontWeight: '600' },
  priceText: { fontSize: 11, color: Colors.textMuted, fontWeight: '500' },
  priceAmount: { fontWeight: '800', color: Colors.blue, fontSize: 12 },
})
