import React, { useEffect, useRef, useState } from 'react'
import { Alert, Animated, Easing, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import * as Calendar from 'expo-calendar'
import PressableScale from '../components/PressableScale'
import { useI18n } from '../context/I18nContext'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Colors, Radius, Spacing } from '../theme'

function fmt24to12(time: string): string {
  if (!time || !time.includes(':')) return time
  const [h, m] = time.split(':').map(Number)
  const ampm = (h ?? 0) >= 12 ? 'PM' : 'AM'
  const h12 = (h ?? 0) % 12 || 12
  return `${h12}:${String(m ?? 0).padStart(2, '0')} ${ampm}`
}

// Returns a human-readable date like "Mon, 2 Jun 2026"
function fmtDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

export default function PaymentConfirmationScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'PaymentConfirmation'>>()
  const route      = useRoute<RouteProp<RootStackParamList, 'PaymentConfirmation'>>()
  const insets     = useSafeAreaInsets()
  const { t }      = useI18n()
  const [calendarAdding, setCalendarAdding] = useState(false)
  const [calendarAdded,  setCalendarAdded]  = useState(false)

  const { bookingId = '', amount = 0, shopName, serviceLabel, dateKey = '', time = '', barberName } = route.params ?? {}

  const scale   = useRef(new Animated.Value(0.6)).current
  const opacity = useRef(new Animated.Value(0)).current
  const slideUp = useRef(new Animated.Value(20)).current

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale,   { toValue: 1, useNativeDriver: true, damping: 18, stiffness: 280, mass: 0.9 }),
      Animated.timing(opacity, { toValue: 1, duration: 300, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true }),
      Animated.spring(slideUp, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 300, mass: 0.8 }),
    ]).start()
  }, [])

  const goHome = () => navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] })

  const handleAddToCalendar = async () => {
    if (calendarAdded || calendarAdding) return
    setCalendarAdding(true)
    try {
      const { status } = await Calendar.requestCalendarPermissionsAsync()
      if (status !== 'granted') {
        Alert.alert(t('permissionNeeded'), t('calendarPermMsg'))
        return
      }

      const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)
      const writable = calendars.find(c =>
        c.allowsModifications &&
        (Platform.OS === 'ios' ? (c.source?.type === 'local' || c.source?.name === 'iCloud') : c.isPrimary),
      ) ?? calendars.find(c => c.allowsModifications)

      if (!writable) {
        Alert.alert(t('noCalendar'), t('noCalendarMsg'))
        return
      }

      const [y, mo, d] = dateKey.split('-').map(Number)
      const [hr, min]  = time.split(':').map(Number)
      const startDate  = new Date(y ?? 2026, (mo ?? 1) - 1, d ?? 1, hr ?? 9, min ?? 0, 0)
      const endDate    = new Date(startDate.getTime() + 60 * 60 * 1000) // default 1-hour block

      await Calendar.createEventAsync(writable.id, {
        title:    `${serviceLabel ?? 'Appointment'} at ${shopName ?? 'Shortcut'}`,
        startDate,
        endDate,
        location: shopName ?? '',
        notes:    [
          barberName ? `Barber: ${barberName}` : null,
          `Booking ref: ${bookingId.slice(-8).toUpperCase()}`,
          'Please arrive 10 minutes early.',
        ].filter(Boolean).join('\n'),
        alarms: [{ relativeOffset: -30 }],
      })

      setCalendarAdded(true)
      Alert.alert(t('added'), t('calendarAdded'))
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'Could not add to calendar. Please try again.')
    } finally {
      setCalendarAdding(false)
    }
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + 20 }]}>
      <Animated.View style={[styles.content, { opacity, transform: [{ translateY: slideUp }] }]}>
        {/* Success ring */}
        <Animated.View style={[styles.successRing, { transform: [{ scale }] }]}>
          <View style={styles.successCircle}>
            <Ionicons name="checkmark" size={48} color="#fff" />
          </View>
        </Animated.View>

        <Text style={styles.title}>{t('bookingConfirmed')}</Text>
        <Text style={styles.subtitle}>{t('apptLockedIn')}</Text>

        {/* Details card */}
        <View style={styles.card}>
          {amount > 0 && (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('depositPaid')}</Text>
              <Text style={styles.rowValue}>EGP {amount.toFixed(0)}</Text>
            </View>
          )}
          {serviceLabel ? (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('service')}</Text>
              <Text style={styles.rowValue} numberOfLines={1}>{serviceLabel}</Text>
            </View>
          ) : null}
          {shopName ? (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('shop')}</Text>
              <Text style={styles.rowValue}>{shopName}</Text>
            </View>
          ) : null}
          {barberName ? (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('barber')}</Text>
              <Text style={styles.rowValue}>{barberName}</Text>
            </View>
          ) : null}
          {dateKey ? (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('date')}</Text>
              <Text style={styles.rowValue}>{fmtDateKey(dateKey)}</Text>
            </View>
          ) : null}
          {time ? (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>{t('time')}</Text>
              <Text style={styles.rowValue}>{fmt24to12(time)}</Text>
            </View>
          ) : null}
          {bookingId ? (
            <>
              <View style={styles.divider} />
              <View style={styles.row}>
                <Text style={styles.rowLabel}>{t('bookingRef')}</Text>
                <Text style={[styles.rowValue, { fontFamily: 'Courier', fontSize: 12 }]}>
                  {bookingId.slice(-8).toUpperCase()}
                </Text>
              </View>
            </>
          ) : null}
        </View>

        {/* Info callout */}
        <View style={styles.infoBox}>
          <Ionicons name="information-circle-outline" size={16} color={Colors.blue} />
          <Text style={styles.infoText}>{t('arriveEarlyNote')}</Text>
        </View>

        {/* Add to Calendar */}
        <TouchableOpacity
          style={[styles.calBtn, calendarAdded && styles.calBtnDone]}
          onPress={handleAddToCalendar}
          activeOpacity={0.75}
          disabled={calendarAdded || calendarAdding}
        >
          <Ionicons
            name={calendarAdded ? 'checkmark-circle' : 'calendar-outline'}
            size={16}
            color={calendarAdded ? Colors.success : Colors.blue}
          />
          <Text style={[styles.calBtnText, calendarAdded && styles.calBtnTextDone]}>
            {calendarAdding ? t('adding') : calendarAdded ? t('addedToCalendar') : t('addToCalendar')}
          </Text>
        </TouchableOpacity>
      </Animated.View>

      <View style={styles.footer}>
        <PressableScale onPress={goHome} activeScale={0.96}>
          <View style={styles.homeBtn}>
            <Text style={styles.homeBtnText}>{t('backToHome')}</Text>
          </View>
        </PressableScale>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { flex: 1, alignItems: 'center', paddingHorizontal: Spacing.xl, paddingTop: 48 },
  successRing: {
    width: 110, height: 110, borderRadius: 55,
    backgroundColor: 'rgba(22,163,74,0.12)',
    alignItems: 'center', justifyContent: 'center', marginBottom: 24,
  },
  successCircle: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: Colors.success,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: Colors.success, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6,
  },
  title:    { fontSize: 26, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.4, marginBottom: 6 },
  subtitle: { fontSize: 15, color: Colors.textMuted, marginBottom: 28 },
  card: {
    width: '100%', backgroundColor: Colors.surface0,
    borderRadius: Radius.xl, padding: Spacing.lg,
    borderWidth: 1, borderColor: Colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    marginBottom: 14,
  },
  row:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  rowLabel:  { fontSize: 13, color: Colors.textMuted, fontWeight: '500' },
  rowValue:  { fontSize: 14, color: Colors.textPrimary, fontWeight: '700', maxWidth: '60%', textAlign: 'right' },
  divider:   { height: 1, backgroundColor: Colors.border, marginVertical: 6 },
  infoBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    backgroundColor: Colors.blueSoft, borderRadius: Radius.lg,
    paddingHorizontal: 14, paddingVertical: 12, width: '100%',
    marginBottom: 12,
  },
  infoText: { flex: 1, fontSize: 13, color: Colors.blue, lineHeight: 18 },
  calBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: Colors.blue, borderRadius: Radius.lg,
    paddingHorizontal: 20, paddingVertical: 12, width: '100%',
    justifyContent: 'center',
  },
  calBtnDone:     { borderColor: Colors.success, backgroundColor: 'rgba(22,163,74,0.08)' },
  calBtnText:     { fontSize: 14, fontWeight: '600', color: Colors.blue },
  calBtnTextDone: { color: Colors.success },
  footer:  { paddingHorizontal: Spacing.xl, paddingTop: 12 },
  homeBtn: {
    backgroundColor: Colors.blue, borderRadius: Radius.lg,
    paddingVertical: 16, alignItems: 'center',
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4,
  },
  homeBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
})
