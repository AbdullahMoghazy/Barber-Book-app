import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert, Animated, Easing, RefreshControl,
  ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import type { RouteProp } from '@react-navigation/native'
import type { RootStackParamList } from '../types/navigation'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQueue } from '../context/QueueContext'
import { useAuth } from '../context/AuthContext'
import { useI18n } from '../context/I18nContext'
import { Colors, Radius, Spacing } from '../theme'

const HEADER_BG = '#0C1A3E'

export default function ShopQueueScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList, 'ShopQueue'>>()
  const route = useRoute<RouteProp<RootStackParamList, 'ShopQueue'>>()
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const { shopId } = route.params ?? {}
  const { isSignedIn } = useAuth()
  const { activeQueue, leaveQueue, refresh } = useQueue()
  const exitRoute = isSignedIn ? 'MainTabs' : 'Login'

  const [refreshing, setRefreshing] = useState(false)
  const pulseAnim = useRef(new Animated.Value(1)).current
  const fadeAnim  = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1, duration: 420,
      easing: Easing.out(Easing.quad), useNativeDriver: true,
    }).start()
  }, [])

  useEffect(() => {
    if (activeQueue?.status === 'ready') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.08, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1,    duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        ])
      )
      loop.start()
      return () => loop.stop()
    } else {
      pulseAnim.setValue(1)
    }
  }, [activeQueue?.status])

  useEffect(() => {
    if (!activeQueue || (shopId && activeQueue.shopId !== shopId)) {
      const t = setTimeout(() => {
        if (navigation.canGoBack()) navigation.goBack()
        else navigation.replace(exitRoute)
      }, 300)
      return () => clearTimeout(t)
    }
  }, [activeQueue, exitRoute, shopId, navigation])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }, [refresh])

  const handleLeave = useCallback(() => {
    Alert.alert(
      t('leaveQueue'),
      t('leaveQueueConfirm'),
      [
        { text: t('no'), style: 'cancel' },
        {
          text: t('yes'),
          style: 'destructive',
          onPress: async () => {
            try {
              await leaveQueue()
              if (navigation.canGoBack()) navigation.goBack()
              else navigation.replace(exitRoute)
            } catch (err) {
              Alert.alert(t('error'), err instanceof Error ? err.message : t('retry'))
            }
          },
        },
      ]
    )
  }, [exitRoute, leaveQueue, navigation, t])

  if (!activeQueue) return null

  const status = activeQueue.status

  const STATUS_META: Record<string, { label: string; color: string; icon: string }> = {
    waiting:   { label: t('queueStatusWaiting'), color: Colors.blue,     icon: 'time-outline' },
    almost:    { label: t('queueStatusAlmost'),  color: Colors.warning,  icon: 'hourglass-outline' },
    ready:     { label: t('queueStatusReady'),   color: Colors.success,  icon: 'checkmark-circle' },
    done:      { label: t('queueStatusDone'),    color: Colors.textMuted, icon: 'checkmark-done-circle' },
    cancelled: { label: t('queueStatusLeft'),    color: Colors.error,    icon: 'close-circle' },
  }

  const meta   = STATUS_META[status] ?? STATUS_META.waiting
  const isDone = status === 'done' || status === 'cancelled'

  const getMessage = () => {
    if (status === 'ready')    return t('queueMsgReady')
    if (status === 'almost')   return t('queueMsgAlmost')
    if (status === 'waiting')  return `${activeQueue.position - 1} ${activeQueue.position === 2 ? 'person' : 'people'} ahead of you.`
    if (status === 'done')     return t('queueMsgDone')
    if (status === 'cancelled') return t('queueMsgLeft')
    return ''
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.replace(exitRoute)}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={22} color={Colors.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t('liveQueue')}</Text>
          <Text style={styles.headerShop} numberOfLines={1}>{activeQueue.shopName}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.blue} colors={[Colors.blue]} />
        }
      >
        <Animated.View style={{ opacity: fadeAnim, gap: Spacing.lg }}>
          {/* Position card */}
          <View style={[styles.positionCard, { borderColor: meta.color + '40' }]}>
            <View style={styles.statusRow}>
              <View style={[styles.statusDot, { backgroundColor: meta.color }]} />
              <Text style={[styles.statusLabel, { color: meta.color }]}>{meta.label}</Text>
            </View>

            <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
              <View style={[styles.positionCircle, { borderColor: meta.color + '30', backgroundColor: meta.color + '0D' }]}>
                {isDone
                  ? <Ionicons name={meta.icon as any} size={54} color={meta.color} />
                  : <>
                      <Text style={[styles.positionNumber, { color: meta.color }]}>{activeQueue.position}</Text>
                      <Text style={[styles.positionSub, { color: meta.color + 'AA' }]}>{t('inQueue')}</Text>
                    </>
                }
              </View>
            </Animated.View>

            <Text style={styles.message}>{getMessage()}</Text>

            {status === 'waiting' && activeQueue.position > 1 && (
              <View style={styles.waitPill}>
                <Ionicons name="timer-outline" size={13} color={Colors.textMuted} />
                <Text style={styles.waitText}>{t('estWait', { min: String(Math.max(5, (activeQueue.position - 1) * 12)) })}</Text>
              </View>
            )}
          </View>

          {/* Guest badge */}
          {activeQueue.isGuest && activeQueue.guestName && (
            <View style={styles.guestBadge}>
              <Ionicons name="person-outline" size={14} color={Colors.blue} />
              <Text style={styles.guestText}>
                {t('inQueueAs')} <Text style={{ fontWeight: '700' }}>{activeQueue.guestName}</Text>
              </Text>
            </View>
          )}

          {/* Info card */}
          <View style={styles.infoCard}>
            {[
              { icon: 'storefront-outline', text: activeQueue.shopName, color: Colors.textMuted },
              { icon: 'time-outline', text: t('joined', { time: new Date(activeQueue.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }), color: Colors.textMuted },
              { icon: 'refresh-outline', text: t('pullToRefresh'), color: Colors.blue },
            ].map(({ icon, text, color }, i, arr) => (
              <View key={icon}>
                <View style={styles.infoRow}>
                  <Ionicons name={icon as any} size={15} color={color} />
                  <Text style={[styles.infoText, { color }]}>{text}</Text>
                </View>
                {i < arr.length - 1 && <View style={styles.infoSep} />}
              </View>
            ))}
          </View>

          {!isDone && (
            <TouchableOpacity style={styles.leaveBtn} onPress={handleLeave} activeOpacity={0.85}>
              <Ionicons name="exit-outline" size={16} color={Colors.error} />
              <Text style={styles.leaveBtnText}>{t('leaveQueue')}</Text>
            </TouchableOpacity>
          )}

          {isDone && (
            <TouchableOpacity
              style={styles.homeBtn}
              onPress={() => navigation.reset({ index: 0, routes: [{ name: exitRoute }] })}
              activeOpacity={0.85}
            >
              <Text style={styles.homeBtnText}>{t('backToHome')}</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: {
    backgroundColor: HEADER_BG, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl, gap: 12,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: Colors.white, letterSpacing: -0.2 },
  headerShop:  { fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 1 },
  content: { padding: Spacing.lg },
  positionCard: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xxl, borderWidth: 1.5,
    padding: Spacing.xl, alignItems: 'center', gap: 16,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08, shadowRadius: 20, elevation: 5,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusDot:  { width: 8, height: 8, borderRadius: 4 },
  statusLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  positionCircle: {
    width: 160, height: 160, borderRadius: 80, borderWidth: 2.5,
    alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  positionNumber: { fontSize: 72, fontWeight: '900', letterSpacing: -3, lineHeight: 78 },
  positionSub:    { fontSize: 13, fontWeight: '600' },
  message:   { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20, paddingHorizontal: 8 },
  waitPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: Colors.surface1, borderRadius: Radius.full,
    paddingHorizontal: 12, paddingVertical: 6,
    borderWidth: 1, borderColor: Colors.border,
  },
  waitText: { fontSize: 12, color: Colors.textMuted, fontWeight: '600' },
  guestBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: Colors.blueSoft, borderRadius: Radius.lg,
    paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: Colors.blue + '30',
  },
  guestText: { fontSize: 13, color: Colors.blue },
  infoCard: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xl,
    borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: Spacing.lg,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  infoRow:  { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 },
  infoSep:  { height: 1, backgroundColor: Colors.border },
  infoText: { fontSize: 14, fontWeight: '500', flex: 1 },
  leaveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    borderWidth: 1.5, borderColor: Colors.error + '50',
    borderRadius: Radius.lg, paddingVertical: 14, backgroundColor: Colors.errorBg,
  },
  leaveBtnText: { fontSize: 15, fontWeight: '700', color: Colors.error },
  homeBtn: {
    backgroundColor: Colors.blue, borderRadius: Radius.lg, paddingVertical: 16, alignItems: 'center',
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4,
  },
  homeBtnText: { fontSize: 15, fontWeight: '700', color: Colors.white },
})
