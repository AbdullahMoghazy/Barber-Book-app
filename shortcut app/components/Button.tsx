import React from 'react'
import {
  ActivityIndicator,
  type StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native'
import { Colors, Radius } from '../theme'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

interface ButtonProps {
  label: string
  onPress: () => void
  variant?: Variant
  size?: Size
  loading?: boolean
  disabled?: boolean
  icon?: React.ReactNode
  leftIcon?: React.ReactNode
  fullWidth?: boolean
  style?: StyleProp<ViewStyle>
}

const variantStyles: Record<Variant, { bg: string; text: string; border?: string }> = {
  primary: { bg: Colors.blue, text: '#fff' },
  secondary: { bg: Colors.surface1, text: Colors.textPrimary, border: Colors.border },
  ghost: { bg: 'transparent', text: Colors.blue },
  danger: { bg: '#fef2f2', text: Colors.error, border: '#fecaca' },
}

const sizeStyles: Record<Size, { px: number; py: number; fontSize: number; radius: number }> = {
  sm: { px: 14, py: 8, fontSize: 13, radius: Radius.md },
  md: { px: 20, py: 13, fontSize: 15, radius: Radius.lg },
  lg: { px: 24, py: 16, fontSize: 16, radius: Radius.lg },
}

export default function Button({
  label, onPress, variant = 'primary', size = 'md',
  loading = false, disabled = false, icon, leftIcon, fullWidth = false, style,
}: ButtonProps) {
  const v = variantStyles[variant]
  const s = sizeStyles[size]

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.82}
      style={[
        styles.base,
        {
          backgroundColor: v.bg,
          paddingHorizontal: s.px,
          paddingVertical: s.py,
          borderRadius: s.radius,
          borderWidth: v.border ? 1 : 0,
          borderColor: v.border,
          opacity: disabled ? 0.5 : 1,
        },
        fullWidth && styles.fullWidth,
        variant === 'primary' && styles.primaryShadow,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variant === 'primary' ? '#fff' : Colors.blue} />
      ) : (
        <View style={styles.inner}>
          {(leftIcon || icon) && <View style={styles.icon}>{leftIcon || icon}</View>}
          <Text style={[styles.label, { fontSize: s.fontSize, color: v.text }]}>{label}</Text>
        </View>
      )}
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center' },
  fullWidth: { width: '100%' },
  primaryShadow: {
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  inner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: {},
  label: { fontWeight: '700', letterSpacing: -0.1 },
})
