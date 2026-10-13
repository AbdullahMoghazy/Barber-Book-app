import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Colors, Radius } from '../theme'

interface QueueBadgeProps {
  count: number
  waitMin: number
  size?: 'sm' | 'md'
}

export default function QueueBadge({ count, waitMin, size = 'md' }: QueueBadgeProps) {
  const isLow = count <= 3
  const isMed = count > 3 && count <= 7
  const color = isLow ? Colors.success : isMed ? Colors.warning : Colors.error
  const bg = isLow ? Colors.successBg : isMed ? Colors.warningBg : Colors.errorBg

  return (
    <View style={[styles.badge, { backgroundColor: bg }, size === 'sm' && styles.sm]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.text, { color }, size === 'sm' && styles.textSm]}>
        {count === 0 ? 'Free' : `${count} · ${waitMin}m`}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 9, paddingVertical: 5,
    borderRadius: Radius.full,
  },
  sm: { paddingHorizontal: 7, paddingVertical: 3.5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  text: { fontSize: 12, fontWeight: '700' },
  textSm: { fontSize: 10 },
})
