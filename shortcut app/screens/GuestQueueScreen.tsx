import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQueue } from '../context/QueueContext'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import { dbQuery } from '../lib/supabase'
import { Colors, Radius, Spacing } from '../theme'
import type { RootStackParamList } from '../types/navigation'

const HEADER_BG = '#0C1A3E'

// Validates Egyptian mobile numbers in common formats:
// 01XXXXXXXXX  |  +201XXXXXXXXX  |  00201XXXXXXXXX
function isValidEgyptPhone(phone: string): boolean {
  const clean = phone.replace(/[\s\-\(\)]/g, '')
  return /^(\+20|0020|0)1[0-25]\d{8}$/.test(clean)
}

export default function GuestQueueScreen() {
  const navigation  = useNavigation<NativeStackNavigationProp<RootStackParamList, 'GuestQueue'>>()
  const route       = useRoute<RouteProp<RootStackParamList, 'GuestQueue'>>()
  const insets      = useSafeAreaInsets()
  const { user }    = useAuth()
  const { t }       = useI18n()
  const { joinQueue, joinQueueAsGuest } = useQueue()

  const { shopId, shopName: paramShopName } = (route.params ?? {}) as Partial<RootStackParamList['GuestQueue']>
  const [name,             setName]             = useState(user?.name ?? '')
  const [phone,            setPhone]            = useState('')
  const [loading,          setLoading]          = useState(false)
  const [verifiedShopName, setVerifiedShopName] = useState<string | null>(null)
  const [shopVerifying,    setShopVerifying]    = useState(true)
  const [shopError,        setShopError]        = useState<string | null>(null)
  const phoneRef  = useRef<TextInput>(null)
  const exitRoute = user ? 'MainTabs' : 'Login'

  useEffect(() => {
    if (!shopId) { setShopVerifying(false); return }
    let cancelled = false
    ;(async () => {
      try {
        const { data } = await dbQuery<{ name: string; is_active: boolean }>(
          'shops',
          { id: `eq.${shopId}`, select: 'name,is_active' },
        )
        if (cancelled) return
        const shop = data?.[0]
        if (!shop || !shop.is_active) {
          setShopError(t('shopUnavailable'))
        } else {
          setVerifiedShopName(shop.name)
        }
      } catch {
        if (!cancelled) setShopError(t('couldNotJoin'))
      } finally {
        if (!cancelled) setShopVerifying(false)
      }
    })()
    return () => { cancelled = true }
  }, [shopId])

  // Deep-link arrived without required shopId — go back gracefully
  if (!shopId) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center', padding: 32 }]}>
        <Ionicons name="qr-code-outline" size={48} color={Colors.textMuted} />
        <Text style={{ fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginTop: 16, textAlign: 'center' }}>
          {t('invalidQR')}
        </Text>
        <Text style={{ fontSize: 14, color: Colors.textMuted, marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
          {t('invalidQrCodeSub')}
        </Text>
        <TouchableOpacity
          style={{ marginTop: 24, backgroundColor: Colors.blue, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32 }}
          onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.reset({ index: 0, routes: [{ name: exitRoute }] })}
          activeOpacity={0.85}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>{t('goBack')}</Text>
        </TouchableOpacity>
      </View>
    )
  }

  // Shop is being verified against the database
  if (shopVerifying) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center', padding: 32 }]}>
        <ActivityIndicator size="large" color={Colors.blue} />
        <Text style={{ fontSize: 14, color: Colors.textMuted, marginTop: 16 }}>{t('verifyingShop')}</Text>
      </View>
    )
  }

  // Shop not found or inactive
  if (shopError) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center', padding: 32 }]}>
        <Ionicons name="alert-circle-outline" size={48} color={Colors.error} />
        <Text style={{ fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginTop: 16, textAlign: 'center' }}>
          {t('shopUnavailable')}
        </Text>
        <Text style={{ fontSize: 14, color: Colors.textMuted, marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
          {shopError}
        </Text>
        <TouchableOpacity
          style={{ marginTop: 24, backgroundColor: Colors.blue, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32 }}
          onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.reset({ index: 0, routes: [{ name: exitRoute }] })}
          activeOpacity={0.85}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>{t('goBack')}</Text>
        </TouchableOpacity>
      </View>
    )
  }

  const handleJoin = async () => {
    const trimName  = name.trim()
    const trimPhone = phone.trim()

    if (trimName.length < 2) {
      Alert.alert(t('nameRequiredTitle'), t('enterFullNameMsg'))
      return
    }
    if (!isValidEgyptPhone(trimPhone)) {
      Alert.alert(t('phoneRequiredTitle'), t('enterValidPhoneMsg'))
      return
    }

    setLoading(true)
    const confirmedShopName = verifiedShopName!
    try {
      // If signed in, use the authenticated join so their user_id is logged.
      // Still capture name/phone for the marketing log via the RPC.
      if (user) {
        await joinQueue(shopId, confirmedShopName)
        navigation.replace('ShopQueue', { shopId, shopName: confirmedShopName })
        return
      }

      // Guest join
      const result = await joinQueueAsGuest(shopId, confirmedShopName, trimName, trimPhone)
      if (!result.ok) {
        Alert.alert('Could not join', result.error || 'Please try again.')
        return
      }
      navigation.replace('ShopQueue', { shopId, shopName: confirmedShopName })
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not join queue. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.replace(exitRoute)}
          activeOpacity={0.8}
        >
          <Ionicons name="close" size={22} color={Colors.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t('joinQueue')}</Text>
          {verifiedShopName ? <Text style={styles.headerShop} numberOfLines={1}>{verifiedShopName}</Text> : null}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Hero card */}
        <View style={styles.heroCard}>
          <View style={styles.heroIcon}>
            <Ionicons name="people" size={32} color={Colors.blue} />
          </View>
          <Text style={styles.heroTitle}>{t('enterYourDetails')}</Text>
          <Text style={styles.heroSub}>
            {t('guestQueueSub', { shopName: verifiedShopName ?? '' })}
          </Text>
        </View>

        {/* Form */}
        <View style={styles.form}>
          {/* Name */}
          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel}>{t('fullName')}</Text>
            <View style={styles.inputRow}>
              <Ionicons name="person-outline" size={18} color={Colors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder={t('yourNamePlaceholder')}
                placeholderTextColor={Colors.textMuted}
                autoCapitalize="words"
                returnKeyType="next"
                onSubmitEditing={() => phoneRef.current?.focus()}
                maxLength={60}
                editable={!loading}
              />
            </View>
          </View>

          {/* Phone */}
          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel}>{t('mobileNumber')}</Text>
            <View style={styles.inputRow}>
              <Ionicons name="call-outline" size={18} color={Colors.textMuted} style={styles.inputIcon} />
              <TextInput
                ref={phoneRef}
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="01X XXXX XXXX"
                placeholderTextColor={Colors.textMuted}
                keyboardType="phone-pad"
                returnKeyType="done"
                onSubmitEditing={handleJoin}
                maxLength={20}
                editable={!loading}
              />
            </View>
            <Text style={styles.fieldHint}>{t('egyptianNumberHint')}</Text>
          </View>

          {/* Privacy note */}
          <View style={styles.privacyRow}>
            <Ionicons name="shield-checkmark-outline" size={13} color={Colors.textMuted} />
            <Text style={styles.privacyText}>{t('privacyNote')}</Text>
          </View>
        </View>

        {/* CTA */}
        <TouchableOpacity
          style={[styles.joinBtn, loading && styles.joinBtnDisabled]}
          onPress={handleJoin}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading
            ? <Text style={styles.joinBtnText}>{t('joiningQueue')}</Text>
            : <>
                <Ionicons name="people-outline" size={18} color="#fff" />
                <Text style={styles.joinBtnText}>{t('joinQueue')}</Text>
              </>
          }
        </TouchableOpacity>

        {/* Sign-in nudge for guests */}
        {!user && (
          <TouchableOpacity
            style={styles.signInNudge}
            onPress={() => navigation.navigate('Login')}
            activeOpacity={0.8}
          >
            <Text style={styles.signInNudgeText}>
              {t('haveAccountSignIn')}<Text style={{ color: Colors.blue, fontWeight: '700' }}>{t('signInInstead')}</Text>
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  header: {
    backgroundColor: HEADER_BG,
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl, gap: 12,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: Colors.white, letterSpacing: -0.2 },
  headerShop:  { fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 1 },

  content: { padding: Spacing.lg, gap: Spacing.xl },

  heroCard: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xxl,
    borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.xl, alignItems: 'center', gap: 12,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06, shadowRadius: 14, elevation: 3,
  },
  heroIcon: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: Colors.blueSoft,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
  },
  heroTitle: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.3 },
  heroSub: {
    fontSize: 13, color: Colors.textMuted, textAlign: 'center', lineHeight: 19,
  },

  form: { gap: Spacing.lg },
  fieldWrap: { gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: Colors.textMuted, letterSpacing: 0.5, textTransform: 'uppercase' },
  inputRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.surface0, borderRadius: Radius.lg,
    borderWidth: 1.5, borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
  },
  inputIcon: { marginRight: 8 },
  input: {
    flex: 1, fontSize: 15, color: Colors.textPrimary,
    paddingVertical: 14, fontWeight: '500',
  },
  fieldHint: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },

  privacyRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 7,
    backgroundColor: Colors.surface1, borderRadius: Radius.lg, padding: Spacing.md,
  },
  privacyText: { flex: 1, fontSize: 12, color: Colors.textMuted, lineHeight: 17 },

  joinBtn: {
    backgroundColor: Colors.blue, borderRadius: Radius.lg,
    paddingVertical: 16, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28, shadowRadius: 10, elevation: 5,
  },
  joinBtnDisabled: { backgroundColor: Colors.surface2, shadowOpacity: 0, elevation: 0 },
  joinBtnText: { fontSize: 16, fontWeight: '800', color: Colors.white, letterSpacing: 0.2 },

  signInNudge: { alignItems: 'center', paddingVertical: 4 },
  signInNudgeText: { fontSize: 13, color: Colors.textMuted },
})
