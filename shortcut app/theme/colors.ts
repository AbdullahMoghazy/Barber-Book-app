export const Colors = {
  // Brand
  black: '#0F0F10',
  white: '#F8F8F6',
  blue: '#2563EB',
  blueDark: '#1D4ED8',
  blueSoft: '#DBEAFE',
  blueSubtle: 'rgba(37,99,235,0.08)',

  // Surfaces (light-first)
  bg: '#EDEDE9',
  surface0: '#F9F9F6',
  surface1: '#F2F2EF',
  surface2: '#E8E8E5',
  surface3: '#DCDCD9',
  border: '#E0E0DC',
  borderSubtle: '#EAEAE7',

  // Text
  textPrimary: '#0F0F10',
  textSecondary: '#4B4B4B',
  textMuted: '#8C8C8A',

  // Status
  success: '#16A34A',
  successBg: '#F0FDF4',
  warning: '#D97706',
  warningBg: '#FFFBEB',
  error: '#DC2626',
  errorBg: '#FEF2F2',

  // Gender accents
  male: '#2563EB',
  female: '#9333EA',

  // Overlay
  overlay: 'rgba(15,15,16,0.45)',
  overlayHeavy: 'rgba(15,15,16,0.72)',
} as const

export type ColorKey = keyof typeof Colors
