import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import AsyncStorage from '@react-native-async-storage/async-storage'

const PREF_PUSH_KEY      = '@shortcut/notif_push'
const PREF_REMINDERS_KEY = '@shortcut/notif_reminders'
export const BOOKING_REMINDER_MINUTES = [30, 10] as const

/**
 * Initialize the notification handler. Call once from App.tsx.
 * Idempotent — safe to call multiple times.
 */
export function initNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert:  true,
      shouldPlaySound:  true,
      shouldSetBadge:   false,
      shouldShowBanner: true,
      shouldShowList:   true,
    }),
  })
}

/** Returns whether the user has push notifications enabled in-app. */
export async function getPushEnabledPref(): Promise<boolean> {
  const v = await AsyncStorage.getItem(PREF_PUSH_KEY)
  return v === null ? true : v !== 'false'
}
/** Persist the user's in-app push toggle. */
export async function setPushEnabledPref(enabled: boolean) {
  await AsyncStorage.setItem(PREF_PUSH_KEY, String(enabled))
}

/** Returns whether the user has reminder notifications enabled. */
export async function getRemindersEnabledPref(): Promise<boolean> {
  const v = await AsyncStorage.getItem(PREF_REMINDERS_KEY)
  return v === null ? true : v !== 'false'
}
/** Persist the user's in-app reminders toggle. */
export async function setRemindersEnabledPref(enabled: boolean) {
  await AsyncStorage.setItem(PREF_REMINDERS_KEY, String(enabled))
}

export async function requestNotificationPermission(): Promise<boolean> {
  const { status: existing } = await Notifications.getPermissionsAsync()
  if (existing === 'granted') return true
  const { status } = await Notifications.requestPermissionsAsync()
  return status === 'granted'
}

export async function getExpoPushToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return null
    const granted = await requestNotificationPermission()
    if (!granted) return null
    const projectId: string | undefined =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId
    const token = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    )
    return token.data
  } catch {
    return null
  }
}

interface BookingNotifInput {
  bookingId: string
  shopName: string
  serviceLabel: string
  dateKey: string   // 'YYYY-MM-DD'
  time: string      // 'HH:MM'
}

export interface ScheduledNotifIds {
  confirmation?: string
  thirtyMin?: string
  tenMin?: string
}

// Schedule: instant confirmation + 30-min warning + 10-min warning.
// Respects the user's reminder preference — only schedules pre-appointment
// reminders if reminders are enabled. Confirmation always fires when push is on.
export async function scheduleBookingNotifications(
  booking: BookingNotifInput,
): Promise<ScheduledNotifIds> {
  const pushEnabled = await getPushEnabledPref()
  if (!pushEnabled) return {}

  const granted = await requestNotificationPermission()
  if (!granted) return {}

  const remindersEnabled = await getRemindersEnabledPref()
  const [firstReminderMinutes, secondReminderMinutes] = BOOKING_REMINDER_MINUTES

  const [year, month, day] = booking.dateKey.split('-').map(Number)
  const [hour, minute]     = booking.time.split(':').map(Number)
  const apptDate = new Date(year, month - 1, day, hour, minute, 0)
  const now      = new Date()
  const ids: ScheduledNotifIds = {}

  // Confirmation — immediate
  ids.confirmation = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Booking Confirmed',
      body: `${booking.serviceLabel} at ${booking.shopName} on ${formatDate(apptDate)} at ${fmt12(booking.time)}.`,
      data: { bookingId: booking.bookingId, type: 'confirmation' },
      sound: true,
    },
    trigger: null, // deliver immediately
  })

  if (!remindersEnabled) return ids

  // First pre-appointment reminder.
  const thirtyBefore = new Date(apptDate.getTime() - firstReminderMinutes * 60 * 1000)
  if (thirtyBefore > now) {
    ids.thirtyMin = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Appointment in ${firstReminderMinutes} minutes`,
        body: `Your ${booking.serviceLabel} at ${booking.shopName} is coming up.`,
        data: { bookingId: booking.bookingId, type: '30min' },
        sound: true,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: thirtyBefore },
    })
  }

  // Final heads-up reminder.
  const tenBefore = new Date(apptDate.getTime() - secondReminderMinutes * 60 * 1000)
  if (tenBefore > now) {
    ids.tenMin = await Notifications.scheduleNotificationAsync({
      content: {
        title: "Time to head out!",
        body: `Your appointment is in ${secondReminderMinutes} minutes — ${booking.shopName} is waiting.`,
        data: { bookingId: booking.bookingId, type: '10min' },
        sound: true,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: tenBefore },
    })
  }

  return ids
}

export async function cancelBookingNotifications(ids: ScheduledNotifIds): Promise<void> {
  const toCancel = [ids.confirmation, ids.thirtyMin, ids.tenMin].filter(Boolean) as string[]
  await Promise.all(toCancel.map(id => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})))
}

function formatDate(d: Date): string {
  const days  = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${days[d.getDay()]}, ${months[d.getMonth()]} ${d.getDate()}`
}

function fmt12(time: string): string {
  if (!time.includes(':')) return time
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}
