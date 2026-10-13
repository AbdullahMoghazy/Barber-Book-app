import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Colors, Radius, Spacing } from '../theme'

interface LocationBarProps {
  locationLabel?: string
  shortLabel?: string
  loading?: boolean
}

export default function LocationBar({ locationLabel, shortLabel, loading = false }: LocationBarProps) {
  const displayLabel = loading ? 'Detecting location…' : shortLabel || locationLabel || 'Detecting location…'
  return (
    <View style={styles.root}>
      <View style={styles.iconWrap}>
        <Ionicons name="location-sharp" size={16} color={Colors.blue} />
      </View>
      <View style={styles.textWrap}>
        <Text style={styles.label}>Current location</Text>
        <Text style={[styles.value, loading && styles.loading]}>{displayLabel}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface0,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.sm,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
  },
  textWrap: {
    flex: 1,
  },
  label: {
    fontSize: 11,
    color: Colors.textMuted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  value: {
    fontSize: 15,
    color: Colors.textPrimary,
    fontWeight: '700',
  },
  loading: {
    color: Colors.textMuted,
    fontStyle: 'italic',
  },
})
