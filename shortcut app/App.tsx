import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View, StyleSheet } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as Notifications from 'expo-notifications'
import { initNotifications } from './lib/notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useBooking, type Booking } from './context/BookingContext'
import RatingModal from './components/RatingModal'
import type { RootStackParamList } from './types/navigation'

import { AuthProvider } from './context/AuthContext'
import { I18nProvider, useI18n } from './context/I18nContext'
import { BookingProvider } from './context/BookingContext'
import { FavoritesProvider } from './context/FavoritesContext'
import { GenderProvider } from './context/GenderContext'
import { LocationProvider } from './context/LocationContext'
import { PromoCodeProvider } from './context/PromoCodeContext'
import { QueueProvider } from './context/QueueContext'
import { ShopsProvider } from './context/ShopsContext'
import OfflineBanner from './components/OfflineBanner'
import ErrorBoundary from './components/ErrorBoundary'
import { useAuth } from './context/AuthContext'
import { reviewedIdsKey } from './lib/localDataKeys'

import LoginScreen from './screens/LoginScreen'
import HomeScreen from './screens/HomeScreen'
import MapScreen from './screens/MapScreen'
import FavoritesScreen from './screens/FavoritesScreen'
import PointsScreen from './screens/PointsScreen'
import ProfileScreen from './screens/ProfileScreen'
import LuxuryBookingScreen from './screens/LuxuryBookingScreen'
import WalkInScreen from './screens/WalkInScreen'
import ShopQueueScreen from './screens/ShopQueueScreen'
import GuestQueueScreen from './screens/GuestQueueScreen'
import PaymentScreen from './screens/PaymentScreen'
import PaymentConfirmationScreen from './screens/PaymentConfirmationScreen'
import CancellationScreen from './screens/CancellationScreen'
import ReviewScreen from './screens/ReviewScreen'
import BookingHistoryScreen from './screens/BookingHistoryScreen'
import TermsScreen from './screens/TermsScreen'
import SettingsScreen from './screens/SettingsScreen'
import HelpSupportScreen from './screens/HelpSupportScreen'
import ChangePasswordScreen from './screens/ChangePasswordScreen'
import OnboardingScreen from './screens/OnboardingScreen'

const ONBOARDING_KEY = '@shortcut/onboarding_done'

function withErrorBoundary<P extends object>(Screen: React.ComponentType<P>): React.ComponentType<P> {
  return function ScreenWithBoundary(props: P) {
    return (
      <ErrorBoundary>
        <Screen {...props} />
      </ErrorBoundary>
    )
  }
}

const SafePaymentScreen = withErrorBoundary(PaymentScreen)
const SafePaymentConfirmationScreen = withErrorBoundary(PaymentConfirmationScreen)
const SafeLuxuryBookingScreen = withErrorBoundary(LuxuryBookingScreen)
const SafeCancellationScreen = withErrorBoundary(CancellationScreen)

// Checks for completed bookings that haven't been rated yet and shows the modal.
// Uses a dismissedIds set so new completed bookings are picked up without an app restart.
function PendingRatingCheck() {
  const { bookings, hydrated } = useBooking()
  const { user } = useAuth()
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set())
  const [reviewedIds,  setReviewedIds]  = useState<Set<string>>(new Set())

  useEffect(() => {
    setDismissedIds(new Set())
    setReviewedIds(new Set())
    if (!user?.id) return
    AsyncStorage.getItem(reviewedIdsKey(user.id)).then(raw => {
      const ids: string[] = raw ? JSON.parse(raw) : []
      setReviewedIds(new Set(ids))
    }).catch(() => {})
  }, [user?.id])

  const pendingBooking = useMemo(() => {
    if (!hydrated) return null
    const today = new Date().toISOString().slice(0, 10)
    return bookings.find(b =>
      b.status !== 'cancelled' &&
      b.paymentStatus !== 'pending' &&
      b.paymentStatus !== 'failed' &&
      b.paymentStatus !== 'refund_required' &&
      (b.status === 'completed' || (b.status === 'confirmed' && b.dateKey < today)) &&
      !reviewedIds.has(b.id) &&
      !dismissedIds.has(b.id),
    ) ?? null
  }, [bookings, hydrated, reviewedIds, dismissedIds])

  if (!pendingBooking) return null
  return (
    <RatingModal
      booking={pendingBooking}
      onDismiss={() => setDismissedIds(prev => new Set([...prev, pendingBooking.id]))}
      onSubmitted={() => setDismissedIds(prev => new Set([...prev, pendingBooking.id]))}
    />
  )
}

const Tab = createBottomTabNavigator()
const Stack = createNativeStackNavigator<RootStackParamList>()
const navigationRef = createNavigationContainerRef<RootStackParamList>()

// Compose all providers into one component so the nesting is declared once
// and doesn't create a 7-level re-render chain in JSX.
// Order matters: providers that depend on others (e.g. QueueProvider uses auth)
// must be nested inside their dependencies.
function compose(...providers: React.ComponentType<{ children: React.ReactNode }>[]) {
  return function AppProviders({ children }: { children: React.ReactNode }) {
    return providers.reduceRight(
      (acc, Provider) => <Provider>{acc}</Provider>,
      children as React.ReactElement,
    )
  }
}

const AppProviders = compose(
  I18nProvider,
  AuthProvider,
  ShopsProvider,
  BookingProvider,
  FavoritesProvider,
  GenderProvider,
  LocationProvider,
  PromoCodeProvider,
  QueueProvider,
)

function MainTabs() {
  const { t } = useI18n()
  return (
    <Tab.Navigator
      id="MainTabs"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: '#3B82F6',
        tabBarInactiveTintColor: '#6B7280',
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600', marginBottom: 2 },
        tabBarStyle: {
          backgroundColor: '#0F172A',
          borderRadius: 34,
          marginHorizontal: 20,
          marginBottom: 18,
          height: 64,
          borderTopWidth: 0,
          paddingTop: 8,
          paddingBottom: 8,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.32,
          shadowRadius: 18,
          elevation: 18,
        },
        tabBarIcon: ({ color, focused, size }: { color: string; focused: boolean; size: number }) => {
          const icons: Record<string, [string, string]> = {
            Home:      ['home',      'home-outline'],
            Map:       ['map',       'map-outline'],
            Favorites: ['heart',     'heart-outline'],
            Points:    ['star',      'star-outline'],
            Profile:   ['person',    'person-outline'],
          }
          const [filled, outline] = icons[route.name] ?? ['help', 'help-outline']
          return <Ionicons name={(focused ? filled : outline) as any} size={size - 1} color={color} />
        },
      })}
    >
      <Tab.Screen name="Home"      component={HomeScreen}      options={{ title: t('tabHome') }} />
      <Tab.Screen name="Map"       component={MapScreen}       options={{ title: t('tabMap') }} />
      <Tab.Screen name="Favorites" component={FavoritesScreen} options={{ title: t('tabFavorites') }} />
      <Tab.Screen name="Points"    component={PointsScreen}    options={{ title: t('tabPoints') }} />
      <Tab.Screen name="Profile"   component={ProfileScreen}   options={{ title: t('tabProfile') }} />
    </Tab.Navigator>
  )
}

// Root guard: enforce auth before allowing access to protected screens
function RootNavigator() {
  const { isSignedIn, isLoading } = useAuth()

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#8B5CF6" />
      </View>
    )
  }

  return (
    <Stack.Navigator id="RootStack" screenOptions={{ headerShown: false }}>
      {isSignedIn ? (
        <>
          <Stack.Screen name="MainTabs" component={MainTabs} />
          <Stack.Screen name="Booking" component={SafeLuxuryBookingScreen} />
          <Stack.Screen name="WalkIn" component={WalkInScreen} />
          <Stack.Screen name="Payment" component={SafePaymentScreen} />
          <Stack.Screen name="PaymentConfirmation" component={SafePaymentConfirmationScreen} />
          <Stack.Screen name="Cancellation" component={SafeCancellationScreen} />
          <Stack.Screen name="Review" component={ReviewScreen} />
          <Stack.Screen name="BookingHistory" component={BookingHistoryScreen} />
          <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
        </>
      ) : (
        <Stack.Screen name="Login" component={LoginScreen} options={{ animation: 'none' }} />
      )}
      {/* These routes are available to both signed-in and guest users —
          ShopQueue + GuestQueue support guest queueing via QR scan. */}
      <Stack.Screen name="ShopQueue"    component={ShopQueueScreen} />
      <Stack.Screen name="GuestQueue"   component={GuestQueueScreen} />
      <Stack.Screen name="Terms" component={TermsScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="HelpSupport" component={HelpSupportScreen} />
    </Stack.Navigator>
  )
}

function AppInner() {
  const { isRTL } = useI18n()
  const notifResponseRef = useRef<Notifications.EventSubscription | null>(null)
  // null = not yet checked, false = needs onboarding, true = already done
  const [onboardingDone, setOnboardingDone] = useState<boolean | null>(null)

  useEffect(() => {
    // Set up the foreground notification handler exactly once.
    initNotifications()

    notifResponseRef.current = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data as Record<string, unknown>
      if (!navigationRef.isReady()) return
      const currentRoute = navigationRef.getCurrentRoute()
      const highlightId = (data?.bookingId as string) ?? null
      // If we're already on BookingHistory, update its params instead of stacking another.
      if (currentRoute?.name === 'BookingHistory') {
        navigationRef.setParams({ highlightId })
      } else {
        navigationRef.navigate('BookingHistory', { highlightId })
      }
    })
    return () => notifResponseRef.current?.remove()
  }, [])

  useEffect(() => {
    AsyncStorage.getItem(ONBOARDING_KEY)
      .then(v => setOnboardingDone(v === '1'))
      .catch(() => setOnboardingDone(true))  // on read error, skip onboarding
  }, [])

  const handleOnboardingComplete = React.useCallback(() => {
    AsyncStorage.setItem(ONBOARDING_KEY, '1').catch(() => {})
    setOnboardingDone(true)
  }, [])

  // Hold the splash until we know whether onboarding is needed.
  if (onboardingDone === null) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#3B82F6" />
      </View>
    )
  }

  if (!onboardingDone) {
    return <OnboardingScreen onComplete={handleOnboardingComplete} />
  }

  return (
    <View style={styles.root}>
      <NavigationContainer
        ref={navigationRef}
        direction={isRTL ? 'rtl' : 'ltr'}
        linking={{
          // Universal/deep links from QR codes route to GuestQueue which collects
          // name + phone before joining. Example URLs:
          //   shortcut://queue?shopId=<uuid>&shopName=Name
          //   https://shortcutapp.co/queue?shopId=<uuid>&shopName=Name
          prefixes: ['shortcut://', 'https://shortcutapp.co'],
          config: {
            screens: {
              GuestQueue: 'queue',
              ShopQueue:  'live-queue',
            },
          },
        }}
      >
        <RootNavigator />
      </NavigationContainer>
      <OfflineBanner />
      <PendingRatingCheck />
    </View>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <AppProviders>
          <AppInner />
        </AppProviders>
      </SafeAreaProvider>
    </ErrorBoundary>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0C1A3E' },
})
