import React, { useState, useEffect, useRef } from 'react'
import {
  ActivityIndicator, Alert, Animated, Easing, KeyboardAvoidingView, Modal,
  Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native'
import { WebView, type WebViewNavigation } from 'react-native-webview'
import PressableScale from '../components/PressableScale'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Colors, Radius, Spacing } from '../theme'
import { auth, dbQuery, rpc, supabaseUrl as SUPABASE_URL } from '../lib/supabase'
import { useBooking } from '../context/BookingContext'
import { useI18n } from '../context/I18nContext'

const FREE_FEES_KEY = '@shortcut/free_fees_remaining'
const FREE_FEES_TOTAL = 10

function fmt24to12(time: string): string {
  if (!time || !time.includes(':')) return time
  const [h, m] = time.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`
}

export default function PaymentScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'Payment'>>()
  const route      = useRoute<RouteProp<RootStackParamList, 'Payment'>>()
  const insets     = useSafeAreaInsets()

  const {
    shopId,
    shopName          = '—',
    barberId,
    barberName,
    serviceId,
    serviceIds,
    serviceLabel      = '—',
    serviceLabels,
    servicePrice      = 0,
    serviceDurationMin,
    dateKey           = '—',
    time              = '—',
  } = route.params ?? {}

  // Total service duration in minutes, passed from LuxuryBookingScreen.
  const durationMin = Math.max(30, serviceDurationMin ?? 30)

  const { t } = useI18n()
  const [promoCode,    setPromoCode]    = useState('')
  const [promoApplied, setPromoApplied] = useState(false)
  const [promoLoading, setPromoLoading] = useState(false)
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discountValue: number; discountType: string } | null>(null)
  const [loading,        setLoading]        = useState(false)
  const [freeFees,       setFreeFees]       = useState<number | null>(null)
  const [serverSynced,   setServerSynced]   = useState(false)
  const [paymobUrl,      setPaymobUrl]      = useState<string | null>(null)
  const [isPolling,      setIsPolling]      = useState(false)
  const [webViewTimedOut, setWebViewTimedOut] = useState(false)
  const submittedRef        = useRef(false)
  const pendingBookingId    = useRef<string | null>(null)
  const pollingCancelledRef = useRef(false)
  const pendingPayload      = useRef<Parameters<typeof createBooking>[0] | null>(null)
  const webViewTimeoutRef   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const {
    createBooking,
    createPendingBooking,
    markBookingFailed,
    markBookingRefundRequired,
    cancelBooking,
    refreshBookings,
  } = useBooking()

  // Cancel any in-flight poll and pending timeout if the screen unmounts
  useEffect(() => () => {
    pollingCancelledRef.current = true
    setPaymobUrl(null)
    setIsPolling(false)
    if (webViewTimeoutRef.current) clearTimeout(webViewTimeoutRef.current)
  }, [])

  const cardAnims = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current

  useEffect(() => {
    Animated.stagger(70, cardAnims.map(v =>
      Animated.timing(v, { toValue: 1, duration: 400, easing: Easing.out(Easing.quad), useNativeDriver: true })
    )).start()
  }, [])

  const animStyle = (idx: number) => ({
    opacity: cardAnims[idx],
    transform: [{ translateY: cardAnims[idx].interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }],
  })

  useEffect(() => {
    let cancelled = false
    async function loadFreeFees() {
      // Do NOT use local cache as default — wait for server to confirm.
      // Setting default to 10 creates false positives for reinstalled apps.
      setFreeFees(null)
      try {
        const session = await auth.getSession()
        if (session) {
          const { data } = await dbQuery<{ free_fees: number }>(
            'user_stats',
            { user_id: `eq.${session.user.id}`, select: 'free_fees' },
          )
          if (!cancelled) {
            if (data && data.length > 0) {
              const serverFees = data[0].free_fees
              // Cache for offline use only — always trust server as source of truth
              await AsyncStorage.setItem(FREE_FEES_KEY, String(serverFees)).catch(() => {})
              setFreeFees(serverFees)
            } else {
              // No user_stats row found — treat as 0
              setFreeFees(0)
            }
            setServerSynced(true)
          }
        } else {
          // Guest user — no free bookings
          if (!cancelled) {
            setFreeFees(0)
            setServerSynced(true)
          }
        }
      } catch (err) {
        // Network error — unblock payment but show warning
        if (!cancelled) {
          setFreeFees(0)
          setServerSynced(true)
        }
      }
    }
    loadFreeFees()
    return () => { cancelled = true }
  }, [])

  const feesLoaded     = freeFees !== null
  // Only trust hasFreeBooking after server confirms — prevents stale-cache false positives
  const hasFreeBooking = feesLoaded && serverSynced && (freeFees ?? 0) > 0
  const feesAfter      = hasFreeBooking ? (freeFees ?? 0) - 1 : 0

  // 10% booking fee — only charged when free passes are exhausted
  const bookingFee    = hasFreeBooking ? 0 : Math.round(servicePrice * 0.1)
  const amountDueBase = bookingFee  // before promo

  const promoDiscount = (() => {
    if (!appliedPromo || amountDueBase === 0) return 0
    if (appliedPromo.discountType === 'percentage') {
      return Math.round(amountDueBase * appliedPromo.discountValue / 100)
    }
    return Math.min(appliedPromo.discountValue, amountDueBase)
  })()

  const amountDue  = Math.max(0, amountDueBase - promoDiscount)
  const payAtShop  = servicePrice - amountDue  // remaining balance

  const handleApplyPromo = async () => {
    const code = promoCode.trim().toUpperCase()
    if (!code) return
    setPromoLoading(true)
    try {
      const session = await auth.getSession()
      if (!session) {
        Alert.alert('Sign in required', 'Please sign in to use promo codes.')
        return
      }
      interface ValidateResult { ok: boolean; error?: string; code?: string; discount_value?: number; discount_type?: string; expires_at?: string }
      const { data, error } = await rpc<ValidateResult>(
        'validate_promo_code',
        { p_code: code },
      )
      if (error || !data?.ok) {
        Alert.alert('Invalid code', data?.error ?? 'This promo code is not valid or has already been used.')
        return
      }
      setAppliedPromo({ code: data.code!, discountValue: data.discount_value!, discountType: data.discount_type! })
      setPromoApplied(true)
    } catch {
      Alert.alert('Error', 'Could not validate code. Please try again.')
    } finally {
      setPromoLoading(false)
    }
  }

  // Poll the booking row every 2 s (up to 30 s) for server-confirmed payment status.
  // Truth lives on the server — we do NOT trust the WebView redirect URL to determine
  // success or failure (those query params are forgeable).
  const startPolling = async (bookingId: string) => {
    setLoading(true)
    setIsPolling(true)
    const session = await auth.getSession()
    if (!session) {
      setLoading(false); setIsPolling(false); submittedRef.current = false
      Alert.alert('Session expired', 'Please sign in again.')
      return
    }

    let attempts = 0
    const MAX_ATTEMPTS = 15              // 15 × 2 s = 30 s

    const checkOnce = async () => {
      if (pollingCancelledRef.current) return
      if (attempts >= MAX_ATTEMPTS) {
        setLoading(false); setIsPolling(false); submittedRef.current = false
        Alert.alert(
          'Payment in progress',
          "We're still confirming your payment — check Booking History in a few minutes.",
        )
        return
      }
      attempts++

      try {
        const { data } = await dbQuery<{ payment_status: string }>(
          'bookings',
          { id: `eq.${bookingId}`, select: 'payment_status' },
        )
        const status = data?.[0]?.payment_status

        if (status === 'paid') {
          if (pollingCancelledRef.current) return
          setLoading(false); setIsPolling(false)
          void refreshBookings()
          // Promo redemption is handled by the webhook server-side.
          // No client-side promo redemption needed for paid bookings.
          navigation.replace('PaymentConfirmation', {
            bookingId, amount: amountDue,
            shopName, serviceLabel, dateKey, time, barberName,
            usedFreeFee: false, feesRemaining: freeFees,
          })
          return
        }

        if (status === 'failed') {
          if (pollingCancelledRef.current) return
          setLoading(false); setIsPolling(false); submittedRef.current = false
          // Clean up the ghost pending booking from local state
          markBookingFailed(bookingId)
          void refreshBookings()
          Alert.alert('Payment failed', 'Your payment was not processed. Please try again.')
          return
        }

        if (status === 'refund_required') {
          if (pollingCancelledRef.current) return
          setLoading(false); setIsPolling(false); submittedRef.current = false
          markBookingRefundRequired(bookingId)
          void refreshBookings()
          Alert.alert(
            'Payment received, booking not secured',
            'Your payment went through, but the slot could not be secured. Support needs to issue a refund or rebook you.',
          )
          return
        }
      } catch { /* network blip — keep polling */ }

      setTimeout(checkOnce, 2000)
    }

    setTimeout(checkOnce, 2000)  // first check after 2 s
  }

  // Used only by the free-booking path (amountDue === 0). Paid bookings are
  // created as 'pending' before the WebView opens and confirmed via polling.
  const finalizeBooking = async (paidAmount: number) => {
    const bookingPayload = pendingPayload.current ?? {
      shopId, barberId, dateKey, time, shopName, barberName,
      serviceId,
      serviceIds:    serviceIds ?? (serviceId ? [serviceId] : []),
      serviceLabel,
      serviceLabels: serviceLabels ?? (serviceLabel !== '—' ? [serviceLabel] : []),
      price:      servicePrice,
      durationMin,
      promoCode:  hasFreeBooking ? undefined : appliedPromo?.code,
      useFreeFee: hasFreeBooking,
    }

    const { ok, booking, error: bookingError, freeFeesRemaining } = await createBooking(bookingPayload)
    if (!ok) throw new Error(bookingError ?? 'Could not confirm booking.')
    if (hasFreeBooking && typeof freeFeesRemaining === 'number') {
      await AsyncStorage.setItem(FREE_FEES_KEY, String(freeFeesRemaining)).catch(() => {})
      setFreeFees(freeFeesRemaining)
    }

    navigation.replace('PaymentConfirmation', {
      bookingId: booking?.id ?? '', amount: paidAmount,
      shopName, serviceLabel, dateKey, time, barberName,
      usedFreeFee: hasFreeBooking,
      feesRemaining: hasFreeBooking ? (freeFeesRemaining ?? feesAfter) : freeFees,
    })
  }

  const handlePay = async () => {
    if (submittedRef.current) return
    submittedRef.current = true
    setLoading(true)
    try {
      // Free booking — skip Paymob entirely
      if (amountDue === 0) {
        await finalizeBooking(0)
        return
      }

      // Paid booking — create a pending booking row first so the webhook can
      // correlate the Paymob order back to this booking via paymob_order_id.
      const session = await auth.getSession()
      if (!session) {
        Alert.alert('Session expired', 'Please sign in again.')
        submittedRef.current = false
        return
      }

      const { ok: bookingOk, bookingId, error: bookingErr } = await createPendingBooking({
        shopId, barberId, dateKey, time, shopName, barberName,
        serviceId,
        serviceIds:    serviceIds ?? (serviceId ? [serviceId] : []),
        serviceLabel,
        serviceLabels: serviceLabels ?? (serviceLabel !== '—' ? [serviceLabel] : []),
        price:      servicePrice,
        durationMin,
      })
      if (!bookingOk || !bookingId) {
        Alert.alert('Booking error', bookingErr ?? 'Could not create booking. Please try again.')
        submittedRef.current = false
        return
      }
      pendingBookingId.current = bookingId
      pendingPayload.current = {
        shopId, barberId, dateKey, time, shopName, barberName,
        serviceId,
        serviceIds:    serviceIds ?? (serviceId ? [serviceId] : []),
        serviceLabel,
        serviceLabels: serviceLabels ?? (serviceLabel !== '—' ? [serviceLabel] : []),
        price:      servicePrice,
        durationMin,
      }

      // SECURITY: amount is NEVER sent from the client.
      // The edge function fetches the booking from DB and calculates the
      // authoritative amount server-side. Only the bookingId and optional
      // promoCode are sent — everything else is derived server-side.
      const res = await fetch(`${SUPABASE_URL}/functions/v1/paymob-order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          bookingId,
          promoCode:    appliedPromo?.code ?? null,
          billingName:  (session.user as any).name ?? session.user.email?.split('@')[0] ?? '',
          billingEmail: session.user.email ?? '',
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.iframeUrl) {
        // Cancel the pending booking so the user can retry cleanly.
        // cancelBooking updates both local state and the DB.
        await cancelBooking(bookingId).catch(() => {})
        pendingBookingId.current = null
        throw new Error(json.error ?? 'Could not reach payment gateway.')
      }

      setPaymobUrl(json.iframeUrl)
    } catch (err: any) {
      if (err?.message === 'slot_taken') {
        Alert.alert(
          'Time slot unavailable',
          'This slot was just booked by someone else. Please go back and choose a different time.',
          [{ text: 'Go Back', onPress: () => navigation.goBack() }],
        )
      } else {
        Alert.alert('Payment error', err?.message ?? 'Could not process payment. Please try again.')
      }
      submittedRef.current = false
    } finally {
      setLoading(false)
    }
  }

  const handleWebViewLoadStart = () => {
    if (webViewTimeoutRef.current) clearTimeout(webViewTimeoutRef.current)
    webViewTimeoutRef.current = setTimeout(() => {
      setWebViewTimedOut(true)
    }, 30_000)
  }

  const handleWebViewLoadEnd = () => {
    if (webViewTimeoutRef.current) {
      clearTimeout(webViewTimeoutRef.current)
      webViewTimeoutRef.current = null
    }
  }

  const handleWebViewError = () => {
    if (webViewTimeoutRef.current) {
      clearTimeout(webViewTimeoutRef.current)
      webViewTimeoutRef.current = null
    }
    setWebViewTimedOut(true)
  }

  const handleWebViewTryAgain = async () => {
    const bookingId = pendingBookingId.current
    if (bookingId) {
      await cancelBooking(bookingId).catch(() => {})
      pendingBookingId.current = null
    }
    setWebViewTimedOut(false)
    setPaymobUrl(null)
    submittedRef.current = false
  }

  // Payment truth lives on the server, not this URL.
  // The URL patterns below detect when Paymob is done with the iframe so we
  // can close the modal and start polling. Whether payment succeeded is
  // determined by polling the booking row — NOT by reading ?success= or
  // txn_response_code from this redirect URL, which any server could forge.
  const handleWebViewNav = (nav: WebViewNavigation) => {
    const url = nav.url
    if (!url.includes('txn_response_code') && !url.includes('success=true') && !url.includes('success=false')) return
    setPaymobUrl(null)
    const bookingId = pendingBookingId.current
    if (bookingId) startPolling(bookingId)
  }

  // Restrict WebView navigation to Paymob domains only.
  // This prevents open-redirect attacks and malicious URL injection.
  // 3DS flows are handled within Paymob's own iframe, not by navigating the main WebView.
  const handleShouldStartLoad = (request: WebViewNavigation): boolean => {
    const url = request.url
    if (!url) return false
    // Allow all paymob.com subdomains
    if (/^https?:\/\/([a-z0-9-]+\.)?paymob\.com/.test(url)) return true
    // Allow about:blank (initial WebView state)
    if (url.startsWith('about:')) return true
    return false
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <StatusBar barStyle="light-content" backgroundColor="#0C1A3E" />

      {/* Dark navy header */}
      <View style={[styles.pageHeader, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.pageBackBtn} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.pageTitle}>{t('checkout')}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Booking summary */}
        <Animated.View style={[styles.summaryCard, animStyle(0)]}>
          <View style={styles.summaryAccent} />
          <Text style={styles.summaryEyebrow}>{t('bookingSummary').toUpperCase()}</Text>
          <Text style={styles.summaryService}>{serviceLabel}</Text>
          <Text style={styles.summaryShop}>{shopName}</Text>
          {barberName ? <Text style={styles.summaryBarber}>with {barberName}</Text> : null}
          <View style={styles.summaryMeta}>
            <View style={styles.summaryMetaItem}>
              <Ionicons name="calendar-outline" size={13} color={Colors.textMuted} />
              <Text style={styles.summaryMetaText}>{dateKey}</Text>
            </View>
            <View style={styles.summaryMetaItem}>
              <Ionicons name="time-outline" size={13} color={Colors.textMuted} />
              <Text style={styles.summaryMetaText}>{fmt24to12(time)}</Text>
            </View>
          </View>
        </Animated.View>

        {/* Price breakdown */}
        <Animated.View style={[styles.priceCard, animStyle(1)]}>

          <Text style={styles.sectionLabel}>{t('priceBreakdown')}</Text>

          {/* Service total row */}
          <View style={styles.breakdownRow}>
            <View style={styles.breakdownLeft}>
              <View style={[styles.breakdownDot, { backgroundColor: Colors.textMuted }]} />
              <Text style={styles.breakdownLabel}>{t('servicePrice')}</Text>
            </View>
            <Text style={styles.breakdownValue}>
              {servicePrice > 0 ? `EGP ${servicePrice}` : '—'}
            </Text>
          </View>

          {/* Booking fee row */}
          {hasFreeBooking ? (
            <View style={styles.freeFeeBanner}>
              <View style={styles.freeFeeLeft}>
                <Ionicons name="gift-outline" size={16} color={Colors.success} />
                <View>
                  <Text style={styles.freeFeeTitle}>{t('bookingFeeFree')}</Text>
                  <Text style={styles.freeFeeSubtitle}>
                    {t('freeFeeUsed', { remaining: feesAfter, total: FREE_FEES_TOTAL })}
                  </Text>
                </View>
              </View>
              <Text style={styles.freeFeeSaved}>EGP 0</Text>
            </View>
          ) : (
            <View>
              <View style={styles.breakdownRow}>
                <View style={styles.breakdownLeft}>
                  <View style={[styles.breakdownDot, { backgroundColor: Colors.blue }]} />
                  <Text style={styles.breakdownLabel}>{t('bookingFee')}</Text>
                </View>
                <Text style={styles.breakdownValue}>EGP {bookingFee}</Text>
              </View>
              <Text style={styles.breakdownNote}>
                Deducted from your balance at the shop
              </Text>
            </View>
          )}

          {/* Promo */}
          {promoApplied && appliedPromo && promoDiscount > 0 && (
            <View style={styles.breakdownRow}>
              <View style={styles.breakdownLeft}>
                <View style={[styles.breakdownDot, { backgroundColor: Colors.success }]} />
                <Text style={[styles.breakdownLabel, { color: Colors.success }]}>
                  Promo · {appliedPromo.code}
                </Text>
              </View>
              <Text style={[styles.breakdownValue, { color: Colors.success }]}>
                {appliedPromo.discountType === 'percentage'
                  ? `−${appliedPromo.discountValue}%`
                  : `−EGP ${promoDiscount}`}
              </Text>
            </View>
          )}

          {/* Divider */}
          <View style={styles.priceDivider} />

          {/* Pay now */}
          <View style={styles.totalRow}>
            <View>
              <Text style={styles.totalLabel}>{t('payNow')}</Text>
              {hasFreeBooking && (
                <Text style={styles.totalFreeNote}>{t('nothingDueToday')}</Text>
              )}
            </View>
            <Text style={[styles.totalValue, hasFreeBooking && styles.totalValueFree]}>
              {hasFreeBooking ? 'FREE' : `EGP ${amountDue}`}
            </Text>
          </View>

          {/* Pay at shop */}
          {servicePrice > 0 && (
            <View style={styles.payAtShopRow}>
              <View style={styles.payAtShopLeft}>
                <Ionicons name="storefront-outline" size={13} color={Colors.textMuted} />
                <Text style={styles.payAtShopLabel}>{t('remainingAtShop')}</Text>
              </View>
              <Text style={styles.payAtShopValue}>EGP {payAtShop}</Text>
            </View>
          )}
        </Animated.View>

        {/* Free fees counter (if none left) */}
        {feesLoaded && !hasFreeBooking && (
          <View style={styles.noFeesBanner}>
            <Ionicons name="information-circle-outline" size={15} color={Colors.warning} />
            <Text style={styles.noFeesText}>
              {t('noFeesBanner', { total: FREE_FEES_TOTAL })}
            </Text>
          </View>
        )}

        {/* Payment method */}
        <Animated.View style={animStyle(2)}>
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('paymentMethod')}</Text>
          <View style={styles.methodRow}>
            <View style={styles.methodIconActive}>
              <Ionicons name="cash-outline" size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.methodLabelActive}>{t('cashAtShop')}</Text>
              <Text style={styles.methodSub}>{t('payAtShop')}</Text>
            </View>
            <View style={styles.radioActive}>
              <View style={styles.radioInner} />
            </View>
          </View>
        </View>
        </Animated.View>

        {/* Promo code — always visible */}
        <Animated.View style={animStyle(3)}>
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('promoCode')}</Text>
          <View style={styles.promoRow}>
            <TextInput
              style={styles.promoInput}
              value={promoCode}
              onChangeText={(text) => setPromoCode(text.slice(0, 50))}
              placeholder={t('enterCode')}
              placeholderTextColor={Colors.textMuted}
              autoCapitalize="characters"
              editable={!promoApplied}
              maxLength={50}
            />
            <PressableScale
              style={[styles.promoBtn, promoApplied && styles.promoBtnApplied]}
              onPress={handleApplyPromo}
              disabled={promoApplied || !promoCode.trim() || promoLoading}
              activeScale={0.94}
            >
              {promoLoading
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.promoBtnText}>{promoApplied ? t('applied') : t('apply')}</Text>}
            </PressableScale>
          </View>
        </View>
        </Animated.View>
      </ScrollView>

      {/* Pay CTA */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <PressableScale
          onPress={handlePay}
          disabled={loading || !feesLoaded}
          activeScale={0.96}
        >
          <View style={[styles.payBtn, loading && styles.payBtnDisabled]}>
            {loading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={18} color="#fff" />
                <Text style={styles.payBtnText}>
                  {hasFreeBooking ? t('freeBooking') : t('confirmAndPay', { amount: amountDue })}
                </Text>
              </>
            )}
          </View>
        </PressableScale>
        <Text style={styles.footerNote}>
          {hasFreeBooking
            ? `Pay EGP ${servicePrice > 0 ? payAtShop : '—'} in full at the shop`
            : `EGP ${payAtShop > 0 ? payAtShop : servicePrice} remaining when you arrive`}
        </Text>
      </View>

      {/* ── Paymob WebView modal ── */}
      <Modal
        visible={!!paymobUrl}
        animationType="slide"
        presentationStyle="pageSheet"
        onShow={() => setWebViewTimedOut(false)}
      >
        <View style={styles.webViewContainer}>
          <View style={[styles.webViewHeader, { paddingTop: insets.top + 8 }]}>
            <TouchableOpacity
              style={styles.webViewClose}
              onPress={() => {
                setPaymobUrl(null)
                const bookingId = pendingBookingId.current
                if (bookingId) startPolling(bookingId)
                else submittedRef.current = false
              }}
            >
              <Ionicons name="close" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.webViewTitle}>{t('securePayment')}</Text>
            <View style={{ width: 38 }} />
          </View>
          <View style={styles.webViewSecureBadge}>
            <Ionicons name="lock-closed" size={12} color={Colors.success} />
            <Text style={styles.webViewSecureText}>{t('sslNote')}</Text>
          </View>
          {paymobUrl && webViewTimedOut ? (
            <View style={styles.webViewErrorWrap}>
              <Ionicons name="cloud-offline-outline" size={48} color={Colors.textMuted} />
              <Text style={styles.webViewErrorTitle}>Payment page unavailable</Text>
              <Text style={styles.webViewErrorSub}>The payment page took too long to load. Please try again.</Text>
              <TouchableOpacity style={styles.webViewRetryBtn} onPress={handleWebViewTryAgain} activeOpacity={0.85}>
                <Text style={styles.webViewRetryText}>Try Again</Text>
              </TouchableOpacity>
            </View>
          ) : paymobUrl ? (
            <WebView
              source={{ uri: paymobUrl }}
              onNavigationStateChange={handleWebViewNav}
              originWhitelist={['https://*.paymob.com', 'https://accept.paymob.com', 'about:*']}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              onLoadStart={handleWebViewLoadStart}
              onLoadEnd={handleWebViewLoadEnd}
              onError={handleWebViewError}
              startInLoadingState
              renderLoading={() => (
                <View style={styles.webViewLoader}>
                  <ActivityIndicator size="large" color={Colors.blue} />
                </View>
              )}
              style={{ flex: 1 }}
            />
          ) : null}
        </View>
      </Modal>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg },

  // Dark navy header
  pageHeader: {
    backgroundColor: '#0C1A3E',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  pageBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: '#fff',
    textAlign: 'center',
    letterSpacing: -0.2,
  },

  // Summary card accent bar
  summaryAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: 4,
    backgroundColor: Colors.blue,
    borderRadius: 4,
  },

  // Summary card
  summaryCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    paddingLeft: Spacing.lg + 4,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  summaryEyebrow: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: Colors.textMuted,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  summaryService: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: -0.3,
    marginBottom: 3,
  },
  summaryShop: { fontSize: 14, fontWeight: '600', color: Colors.textSecondary, marginBottom: 2 },
  summaryBarber: { fontSize: 13, color: Colors.blue, fontWeight: '600', marginBottom: 8 },
  summaryMeta: { flexDirection: 'row', gap: 18, marginTop: 4 },
  summaryMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  summaryMetaText: { fontSize: 13, color: Colors.textMuted, fontWeight: '500' },

  // Price breakdown card
  priceCard: {
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: Colors.textMuted,
    textTransform: 'uppercase',
    marginBottom: 14,
  },

  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  breakdownLeft: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  breakdownDot: { width: 7, height: 7, borderRadius: 4 },
  breakdownLabel: { fontSize: 14, color: Colors.textSecondary },
  breakdownValue: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  breakdownNote: {
    fontSize: 11,
    color: Colors.textMuted,
    marginLeft: 16,
    marginTop: -6,
    marginBottom: 10,
  },

  // Free fee banner
  freeFeeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.successBg,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.success + '30',
  },
  freeFeeLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  freeFeeTitle: { fontSize: 13, fontWeight: '700', color: Colors.success },
  freeFeeSubtitle: { fontSize: 11, color: Colors.success, opacity: 0.8, marginTop: 1 },
  freeFeeSaved: { fontSize: 14, fontWeight: '700', color: Colors.success },

  priceDivider: { height: 1, backgroundColor: Colors.border, marginVertical: 12 },

  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  totalLabel: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  totalFreeNote: { fontSize: 11, color: Colors.success, marginTop: 1, fontWeight: '600' },
  totalValue: { fontSize: 20, fontWeight: '800', color: Colors.blue },
  totalValueFree: { color: Colors.success },

  payAtShopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSubtle,
    marginTop: 2,
  },
  payAtShopLeft: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  payAtShopLabel: { fontSize: 12, color: Colors.textMuted },
  payAtShopValue: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },

  // No fees banner
  noFeesBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    backgroundColor: Colors.warningBg,
    borderRadius: Radius.lg,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.warning + '30',
  },
  noFeesText: { flex: 1, fontSize: 12, color: Colors.warning, lineHeight: 18, fontWeight: '500' },

  section: { marginBottom: 12 },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.xl,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  methodRowActive: { borderColor: Colors.blue, backgroundColor: Colors.blueSubtle },
  methodIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodIconActive: { backgroundColor: Colors.blue },
  methodLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginBottom: 1 },
  methodLabelActive: { color: Colors.blue },
  methodSub: { fontSize: 12, color: Colors.textMuted },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: { borderColor: Colors.blue },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.blue },

  promoRow: { flexDirection: 'row', gap: 8 },
  promoInput: {
    flex: 1,
    backgroundColor: Colors.surface0,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  promoBtn: {
    backgroundColor: Colors.blue,
    paddingHorizontal: 16,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoBtnApplied: { backgroundColor: Colors.success },
  promoBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  footer: {
    paddingHorizontal: Spacing.xl,
    paddingTop: 12,
    backgroundColor: Colors.bg,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  payBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 16,
    marginBottom: 8,
    shadowColor: Colors.blue,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  payBtnDisabled: { opacity: 0.55 },
  payBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  footerNote: { fontSize: 11, color: Colors.textMuted, textAlign: 'center' },
  webViewContainer: { flex: 1, backgroundColor: Colors.bg },
  webViewHeader: {
    backgroundColor: Colors.surface0, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.lg, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  webViewClose: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  webViewTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  webViewSecureBadge: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 5, paddingVertical: 8, backgroundColor: Colors.successBg,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  webViewSecureText: { fontSize: 11, color: Colors.success, fontWeight: '600' },
  webViewLoader: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  webViewErrorWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  webViewErrorTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  webViewErrorSub: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', lineHeight: 20 },
  webViewRetryBtn: {
    marginTop: 8,
    backgroundColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 13,
    paddingHorizontal: 40,
  },
  webViewRetryText: { fontSize: 15, fontWeight: '700', color: '#fff' },
})
