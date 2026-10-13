import React, { useRef, useState } from 'react'
import {
  Animated, Dimensions, Easing, Platform, StatusBar, StyleSheet,
  Text, TouchableOpacity, View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useI18n } from '../context/I18nContext'
import { Colors, Radius, Spacing } from '../theme'

const { width: SW } = Dimensions.get('window')

interface Page {
  icon: React.ComponentProps<typeof Ionicons>['name']
  iconColor: string
  iconBg: string
  title: string
  body: string
}

interface Props {
  onComplete: () => void
}

export default function OnboardingScreen({ onComplete }: Props) {
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const [page, setPage] = useState(0)
  const slideX  = useRef(new Animated.Value(0)).current
  const fadeAnim = useRef(new Animated.Value(1)).current

  const PAGES: Page[] = [
    {
      icon: 'cut',
      iconColor: '#3B82F6',
      iconBg: 'rgba(59,130,246,0.12)',
      title: t('onboardTitle1'),
      body: t('onboardBody1'),
    },
    {
      icon: 'flash',
      iconColor: '#F59E0B',
      iconBg: 'rgba(245,158,11,0.12)',
      title: t('onboardTitle2'),
      body: t('onboardBody2'),
    },
    {
      icon: 'star',
      iconColor: '#8B5CF6',
      iconBg: 'rgba(139,92,246,0.12)',
      title: t('onboardTitle3'),
      body: t('onboardBody3'),
    },
  ]

  const isLast = page === PAGES.length - 1

  const animateTo = (nextPage: number) => {
    const direction = nextPage > page ? -1 : 1
    Animated.sequence([
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 0, duration: 120, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(slideX, { toValue: direction * 40, duration: 120, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    ]).start(() => {
      setPage(nextPage)
      slideX.setValue(-direction * 40)
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(slideX, { toValue: 0, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]).start()
    })
  }

  const handleNext = () => {
    if (isLast) { onComplete(); return }
    animateTo(page + 1)
  }

  const { icon, iconColor, iconBg, title, body } = PAGES[page]!

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + Spacing.lg }]}>
      <StatusBar barStyle="light-content" backgroundColor="#0C1A3E" />

      {/* Skip */}
      <TouchableOpacity style={styles.skipBtn} onPress={onComplete} activeOpacity={0.7}>
        <Text style={styles.skipText}>{t('skip')}</Text>
      </TouchableOpacity>

      {/* Content */}
      <Animated.View style={[styles.center, { opacity: fadeAnim, transform: [{ translateX: slideX }] }]}>
        <View style={[styles.iconRing, { backgroundColor: iconBg }]}>
          <Ionicons name={icon} size={56} color={iconColor} />
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
      </Animated.View>

      {/* Dots */}
      <View style={styles.dots}>
        {PAGES.map((_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              i === page ? styles.dotActive : styles.dotInactive,
            ]}
          />
        ))}
      </View>

      {/* CTA */}
      <TouchableOpacity style={styles.btn} onPress={handleNext} activeOpacity={0.85}>
        <Text style={styles.btnText}>{isLast ? t('getStarted') : t('next')}</Text>
        <Ionicons name={isLast ? 'checkmark' : 'arrow-forward'} size={18} color="#fff" />
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0C1A3E',
    paddingHorizontal: Spacing.xl,
    justifyContent: 'space-between',
  },
  skipBtn: {
    alignSelf: 'flex-end',
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginTop: Platform.OS === 'android' ? 8 : 0,
  },
  skipText: { fontSize: 14, color: 'rgba(255,255,255,0.45)', fontWeight: '500' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  iconRing: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 40,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 16,
  },
  body: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.60)',
    textAlign: 'center',
    lineHeight: 24,
    maxWidth: SW * 0.78,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 24,
  },
  dot:         { width: 8, height: 8, borderRadius: 4 },
  dotActive:   { width: 24, backgroundColor: '#3B82F6' },
  dotInactive: { backgroundColor: 'rgba(255,255,255,0.2)' },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#3B82F6',
    borderRadius: Radius.lg,
    paddingVertical: 16,
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  btnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
})
