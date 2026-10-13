import React, { useEffect, useRef } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { Colors, Radius } from '../theme'

function SkeletonBlock({ width, height, style }: { width: number | string; height: number; style?: object }) {
  const opacity = useRef(new Animated.Value(0.4)).current
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.9, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ])
    )
    anim.start()
    return () => anim.stop()
  }, [])
  return (
    <Animated.View style={[{ width: width as number, height, backgroundColor: Colors.surface2, borderRadius: Radius.md }, style, { opacity }]} />
  )
}

export function ShopCardSkeleton() {
  return (
    <View style={styles.card}>
      <SkeletonBlock width="100%" height={148} style={{ borderRadius: 0 }} />
      <View style={styles.body}>
        <SkeletonBlock width="60%" height={16} style={{ marginBottom: 8 }} />
        <SkeletonBlock width="40%" height={12} style={{ marginBottom: 12 }} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <SkeletonBlock width={60} height={24} />
          <SkeletonBlock width={80} height={24} />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xl,
    marginBottom: 12, overflow: 'hidden',
    borderWidth: 1, borderColor: Colors.border,
  },
  body: { padding: 13 },
})
