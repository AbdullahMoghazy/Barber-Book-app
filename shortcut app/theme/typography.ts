import { Platform, TextStyle } from 'react-native'

const fontFamily = Platform.select({
  ios: 'SF Pro Display',
  android: 'Inter',
  default: 'System',
})

export const Typography = {
  h1: {
    fontFamily,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 40,
  } as TextStyle,
  h2: {
    fontFamily,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.3,
    lineHeight: 32,
  } as TextStyle,
  h3: {
    fontFamily,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 28,
  } as TextStyle,
  h4: {
    fontFamily,
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.1,
    lineHeight: 24,
  } as TextStyle,
  body: {
    fontFamily,
    fontSize: 15,
    fontWeight: '400',
    lineHeight: 22,
  } as TextStyle,
  bodyMedium: {
    fontFamily,
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
  } as TextStyle,
  small: {
    fontFamily,
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 18,
  } as TextStyle,
  smallMedium: {
    fontFamily,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  } as TextStyle,
  caption: {
    fontFamily,
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 16,
    letterSpacing: 0.4,
  } as TextStyle,
  label: {
    fontFamily,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  } as TextStyle,
}
