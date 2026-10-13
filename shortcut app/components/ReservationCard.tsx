import React, { useEffect, useRef } from 'react'
import {
  Animated, Dimensions, Easing, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Defs, LinearGradient as SvgGradient, Stop, Rect, Circle } from 'react-native-svg'
import { Colors, Radius, Spacing } from '../theme'

const { width: SW } = Dimensions.get('window')

export type ReservationStatus = 'confirmed' | 'waiting' | 'in progress'

export interface ReservationInfo {
  serviceLabel: string
  shopName: string
  time: string
  barberName?: string
  status: ReservationStatus
}

interface Props {
  reservation?: ReservationInfo | null
  onPress?: () => void
}

const STATUS_CFG: Record<ReservationStatus, {
  color: string; bg: string; icon: string; label: string
}> = {
  confirmed:     { color: '#34D399', bg: 'rgba(52,211,153,0.18)',  icon: 'checkmark-circle', label: 'Confirmed' },
  waiting:       { color: '#FBBF24', bg: 'rgba(251,191,36,0.18)',  icon: 'time',              label: 'Waiting' },
  'in progress': { color: '#60A5FA', bg: 'rgba(96,165,250,0.18)', icon: 'flash',             label: 'In Progress' },
}

export default function ReservationCard({ reservation, onPress }: Props) {
  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(10)).current
  const pulseAnim = useRef(new Animated.Value(1)).current

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1, duration: 380,
        easing: Easing.bezier(0.23, 1, 0.32, 1),
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0, useNativeDriver: true,
        damping: 22, stiffness: 280,
      } as any),
    ]).start()

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.6, duration: 900,
          easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1, duration: 900,
          easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
      ]),
    )
    pulse.start()
    return () => pulse.stop()
  }, [])

  if (!reservation) return null
  const cfg = STATUS_CFG[reservation.status]

  return (
    <Animated.View
      style={[
        styles.wrapper,
        { opacity: fadeAnim, transform: [{ translateY: slideAnim }] },
      ]}
    >
      <TouchableOpacity
        activeOpacity={onPress ? 0.84 : 1}
        style={styles.card}
        onPress={onPress}
      >
        {/* Dark navy gradient background */}
        <Svg
          style={StyleSheet.absoluteFill}
          width={SW}
          height={240}
          preserveAspectRatio="none"
        >
          <Defs>
            <SvgGradient id="rcBg" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0"   stopColor="#0D1F4A" stopOpacity="1" />
              <Stop offset="0.6" stopColor="#0A1835" stopOpacity="1" />
              <Stop offset="1"   stopColor="#060F22" stopOpacity="1" />
            </SvgGradient>
          </Defs>
          <Rect x="0" y="0" width={SW} height={240} fill="url(#rcBg)" />
        </Svg>

        {/* Decorative glow orb top-right */}
        <Svg
          style={StyleSheet.absoluteFill}
          width={SW}
          height={240}
          pointerEvents="none"
        >
          <Circle cx={SW * 0.85} cy={20} r={70} fill={cfg.color} fillOpacity="0.07" />
        </Svg>

        {/* Left status accent bar */}
        <View style={[styles.accentBar, { backgroundColor: cfg.color }]} />

        {/* Card content */}
        <View style={styles.content}>
          {/* Top row */}
          <View style={styles.topRow}>
            <Text style={styles.eyebrow}>UPCOMING BOOKING</Text>
            <View style={[styles.statusPill, { backgroundColor: cfg.bg }]}>
              {/* Pulsing ring behind dot */}
              <View style={styles.dotWrap}>
                <Animated.View
                  style={[
                    styles.pulseDot,
                    {
                      backgroundColor: cfg.color,
                      transform: [{ scale: pulseAnim }],
                      opacity: pulseAnim.interpolate({
                        inputRange: [1, 1.6],
                        outputRange: [0.45, 0],
                      }),
                    },
                  ]}
                />
                <View style={[styles.solidDot, { backgroundColor: cfg.color }]} />
              </View>
              <Text style={[styles.pillText, { color: cfg.color }]}>{cfg.label}</Text>
            </View>
          </View>

          {/* Service name — big and bold */}
          <Text style={styles.service} numberOfLines={1}>
            {reservation.serviceLabel}
          </Text>

          {/* Shop */}
          <Text style={styles.shop} numberOfLines={1}>{reservation.shopName}</Text>

          {/* Barber */}
          {reservation.barberName ? (
            <View style={styles.barberRow}>
              <Ionicons name="person-outline" size={11} color={cfg.color} />
              <Text style={[styles.barber, { color: cfg.color }]}>
                with {reservation.barberName}
              </Text>
            </View>
          ) : null}

          {/* Divider */}
          <View style={styles.divider} />

          {/* Footer */}
          <View style={styles.footer}>
            <View style={styles.timeChip}>
              <Ionicons name="calendar-outline" size={13} color="rgba(255,255,255,0.55)" />
              <Text style={styles.timeText}>{reservation.time}</Text>
            </View>
            {onPress ? (
              <View style={styles.manageRow}>
                <Text style={styles.manageText}>Manage</Text>
                <Ionicons name="chevron-forward" size={13} color="rgba(255,255,255,0.35)" />
              </View>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: Spacing.lg },

  card: {
    borderRadius: 22,
    overflow: 'hidden',
    paddingLeft: Spacing.lg + 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    shadowColor: '#1E40AF',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 10,
  },

  accentBar: {
    position: 'absolute',
    left: 0, top: 0, bottom: 0,
    width: 4,
  },

  content: { padding: Spacing.lg, paddingLeft: Spacing.md },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  eyebrow: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.8,
    color: 'rgba(255,255,255,0.3)',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  dotWrap: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  pulseDot: {
    position: 'absolute',
    width: 12, height: 12,
    borderRadius: 6,
  },
  solidDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '700' },

  service: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  shop: {
    fontSize: 14,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.6)',
    marginBottom: 3,
  },
  barberRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  barber: { fontSize: 13, fontWeight: '600' },

  divider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
    marginVertical: 12,
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.07)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  timeText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.72)',
    fontWeight: '600',
  },
  manageRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  manageText: { fontSize: 12, color: 'rgba(255,255,255,0.35)', fontWeight: '600' },
})
