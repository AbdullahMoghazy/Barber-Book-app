import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator, Alert, Animated, Dimensions, Easing, Modal, ScrollView, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Circle } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import QRCode from 'react-native-qrcode-svg'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { RootStackParamList } from '../types/navigation'
import { useQueue } from '../context/QueueContext'
import { getShopById, getWalkInQrPayload, parseQueueQrPayload } from '../data/shops'
import { useShops } from '../context/ShopsContext'
import { useI18n } from '../context/I18nContext'
import QRScanner from '../components/QRScanner'
import { Colors, Radius, Spacing } from '../theme'

type Props = NativeStackScreenProps<RootStackParamList, 'WalkIn'>

const HEADER_BG = '#0C1A3E'
const { width: SW } = Dimensions.get('window')

export default function WalkInScreen({ route, navigation }: Props) {
  // FIX: Don't default to shop '1' — use the nearest open shop if none provided
  const { shopId: routeShopId, shopName: nameParam } = route.params ?? {}
  const { queueMap } = useQueue()
  const { shops, loading } = useShops()
  const insets = useSafeAreaInsets()
  const { t } = useI18n()

  // If no shopId passed, pick the open shop with shortest queue
  const resolvedShopId = useMemo(() => {
    if (routeShopId) return routeShopId
    const open = shops.filter((s) => s.isOpen)
    if (!open.length) return shops[0]?.id ?? ''
    return [...open].sort((a, b) => (queueMap[a.id]?.count ?? 99) - (queueMap[b.id]?.count ?? 99))[0].id
  }, [routeShopId, shops, queueMap])

  const shop = getShopById(resolvedShopId)
  const shopName = shop?.name ?? nameParam ?? 'Shop'
  const payload = getWalkInQrPayload(resolvedShopId, shopName)
  const [showScanner, setShowScanner] = useState(false)

  const fadeAnim  = useRef(new Animated.Value(0)).current
  const slideAnim = useRef(new Animated.Value(-16)).current
  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 9, tension: 55, useNativeDriver: true }),
    ]).start()
  }, [])

  const handleScan = (data: string) => {
    const parsed = parseQueueQrPayload(data)
    if (parsed?.shopId === resolvedShopId) {
      setShowScanner(false)
      navigation.replace('GuestQueue', { shopId: resolvedShopId, shopName })
    } else {
      setShowScanner(false)
      Alert.alert(t('qrNotRecognised'), t('scanAtEntrance'))
    }
  }

  if (shops.length === 0 && loading) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color={Colors.blue} />
      </View>
    )
  }

  if (shops.length === 0) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        <Text style={{ color: Colors.textSecondary, textAlign: 'center', marginBottom: 16 }}>
          {t('couldNotLoadShops')}
        </Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={{ color: Colors.blue, fontWeight: '700' }}>{t('goBack')}</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View style={styles.root}>
      {/* Dark header */}
      <Animated.View
        style={[styles.header, { paddingTop: insets.top + 16 }, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={SW} height={140}>
            <Circle cx={SW + 10} cy={-10} r={160} fill="rgba(255,255,255,0.034)" />
            <Circle cx={-16} cy={140} r={120} fill="rgba(255,255,255,0.025)" />
            <Circle cx={SW * 0.6} cy={60} r={200} fill="rgba(59,130,246,0.065)" />
          </Svg>
        </View>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="chevron-back" size={22} color="rgba(255,255,255,0.8)" />
        </TouchableOpacity>
        <Text style={styles.eyebrow}>SHORTCUT</Text>
        <Text style={styles.headerTitle}>{t('walkInQueue')}</Text>
        <Text style={styles.headerSub}>{shopName}</Text>
      </Animated.View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Live queue info */}
        {queueMap[resolvedShopId] && (
          <View style={styles.queueInfo}>
            <Ionicons name="time-outline" size={16} color={Colors.blue} />
            <Text style={styles.queueInfoText}>
              {queueMap[resolvedShopId].count === 0
                ? t('noOneWaiting')
                : t('peopleAheadWait', { n: String(queueMap[resolvedShopId].count), min: String(queueMap[resolvedShopId].avgWaitMin) })}
            </Text>
          </View>
        )}

        {/* How to join */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>{t('howToJoin')}</Text>
          <View style={styles.step}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>1</Text></View>
            <Text style={styles.stepText}>{t('walkInStep1')}</Text>
          </View>
          <View style={styles.step}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>2</Text></View>
            <Text style={styles.stepText}>{t('walkInStep2')}</Text>
          </View>
          <View style={styles.step}>
            <View style={styles.stepNum}><Text style={styles.stepNumText}>3</Text></View>
            <Text style={styles.stepText}>{t('walkInStep3')}</Text>
          </View>
        </View>

        {/* Scan button */}
        <TouchableOpacity
          style={styles.scanButton}
          onPress={() => setShowScanner(true)}
          activeOpacity={0.85}
        >
          <Ionicons name="scan" size={22} color={Colors.white} />
          <Text style={styles.scanButtonText}>{t('startScanning')}</Text>
        </TouchableOpacity>

        {/* Divider */}
        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>{t('orViewQrCode')}</Text>
          <View style={styles.dividerLine} />
        </View>

        {/* Shop QR (for demo / testing) */}
        <View style={styles.qrCard}>
          <Text style={styles.qrCardLabel}>{t('shopEntranceQr')}</Text>
          <Text style={styles.qrCardSub}>{t('qrCodeDisplayedAt', { shopName })}</Text>
          <View style={styles.qrBox}>
            <QRCode
              value={payload}
              size={180}
              backgroundColor="#FFFFFF"
              color={Colors.textPrimary}
            />
          </View>
          <Text style={styles.payloadText}>{payload}</Text>
        </View>
      </ScrollView>

      <Modal
        visible={showScanner}
        animationType="slide"
        onRequestClose={() => setShowScanner(false)}
      >
        <View style={styles.scannerModal}>
          <QRScanner onScan={handleScan} shopName={shopName} />
          <TouchableOpacity
            style={[styles.closeButton, { top: insets.top + 16 }]}
            onPress={() => setShowScanner(false)}
            activeOpacity={0.85}
          >
            <Ionicons name="close" size={26} color={Colors.white} />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: Spacing.xl,
    paddingBottom: 22,
    overflow: 'hidden',
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center', marginBottom: 10,
  },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 2.8, color: 'rgba(255,255,255,0.32)', marginBottom: 3 },
  headerTitle: { fontSize: 26, fontWeight: '800', color: Colors.white, letterSpacing: -0.4 },
  headerSub: { fontSize: 13, color: 'rgba(255,255,255,0.5)', marginTop: 3, fontWeight: '500' },
  scrollView: { flex: 1 },
  content: { padding: Spacing.xl },

  queueInfo: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Colors.blueSoft, borderRadius: Radius.lg,
    padding: Spacing.md, marginBottom: Spacing.xl,
    borderWidth: 1, borderColor: Colors.blue + '30',
  },
  queueInfoText: { fontSize: 13, color: Colors.blue, fontWeight: '600', flex: 1 },

  sectionCard: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xl,
    borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.lg, marginBottom: Spacing.xl, gap: 12,
  },
  sectionLabel: {
    fontSize: 11, fontWeight: '700', color: Colors.textMuted,
    letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 4,
  },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stepNum: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: Colors.blue, alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  stepNumText: { fontSize: 11, fontWeight: '800', color: Colors.white },
  stepText: { flex: 1, fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },

  scanButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.blue, borderRadius: Radius.lg,
    paddingVertical: 16, marginBottom: Spacing.xl, gap: Spacing.sm,
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28, shadowRadius: 10, elevation: 5,
  },
  scanButtonText: { color: Colors.white, fontWeight: '700', fontSize: 15 },

  dividerRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: Spacing.xl,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerText: { fontSize: 12, color: Colors.textMuted },

  qrCard: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xl,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.xl,
    alignItems: 'center',
  },
  qrCardLabel: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  qrCardSub: { fontSize: 12, color: Colors.textMuted, marginBottom: Spacing.lg },
  qrBox: {
    padding: Spacing.lg, backgroundColor: Colors.white,
    borderRadius: Radius.lg, marginBottom: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
  },
  payloadText: { fontSize: 11, color: Colors.textMuted, fontFamily: 'monospace' },

  scannerModal: { flex: 1, backgroundColor: Colors.black },
  closeButton: {
    position: 'absolute', right: Spacing.xl,
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
  },
})
