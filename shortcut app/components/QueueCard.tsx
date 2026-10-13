import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import QueueBadge from './QueueBadge'
import { Colors, Radius, Spacing } from '../theme'

export interface ActiveQueueInfo {
  shopId: string
  shopName: string
  position: number
  estimatedWaitMin: number
  status: 'waiting' | 'almost' | 'ready' | 'done' | 'cancelled'
}

interface Props {
  activeQueue?: ActiveQueueInfo | null
  currentQueueCount?: number
  onJoinPress: () => void
  onViewPress?: () => void
}

const STATUS_CFG: Record<ActiveQueueInfo['status'], { label: string; color: string; bg: string }> = {
  waiting:   { label: 'Waiting',      color: Colors.textSecondary, bg: Colors.surface2 },
  almost:    { label: 'Almost there', color: Colors.warning,       bg: Colors.warningBg },
  ready:     { label: "You're up!",   color: Colors.success,       bg: Colors.successBg },
  done:      { label: 'Completed',    color: Colors.textMuted,      bg: Colors.surface1 },
  cancelled: { label: 'Cancelled',    color: Colors.textMuted,      bg: Colors.surface1 },
}

export default function QueueCard({ activeQueue, currentQueueCount = 0, onJoinPress, onViewPress }: Props) {
  const isActive = Boolean(activeQueue)
  const cfg = activeQueue ? STATUS_CFG[activeQueue.status] : null

  return (
    <View style={styles.card}>
      <View style={[styles.cardAccent, { backgroundColor: isActive ? (cfg?.color ?? Colors.blue) : Colors.blue }]} />
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>LIVE QUEUE</Text>
          {isActive && <Text style={styles.shopName}>{activeQueue!.shopName}</Text>}
        </View>
        <QueueBadge count={currentQueueCount} waitMin={activeQueue?.estimatedWaitMin ?? 0} size="sm" />
      </View>

      {isActive ? (
        <>
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statVal}>#{currentQueueCount}</Text>
              <Text style={styles.statLabel}>In queue</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statVal}>#{activeQueue!.position}</Text>
              <Text style={styles.statLabel}>Your spot</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statVal}>{activeQueue!.estimatedWaitMin}m</Text>
              <Text style={styles.statLabel}>Est. wait</Text>
            </View>
          </View>

          <View style={[styles.statusPill, { backgroundColor: cfg?.bg ?? Colors.surface1 }]}>
            <View style={[styles.statusDot, { backgroundColor: cfg?.color ?? Colors.textMuted }]} />
            <Text style={[styles.statusLabel, { color: cfg?.color ?? Colors.textMuted }]}>{cfg?.label ?? ''}</Text>
          </View>

          <TouchableOpacity style={styles.viewBtn} onPress={onViewPress} activeOpacity={0.82}>
            <Ionicons name="ticket-outline" size={16} color={Colors.blue} />
            <Text style={styles.viewBtnText}>View queue details</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.emptyMsg}>No active queue. Scan a QR code at a shop or tap below to walk in.</Text>
          <TouchableOpacity style={styles.joinBtn} onPress={onJoinPress} activeOpacity={0.86}>
            <Ionicons name="qr-code" size={16} color="#fff" />
            <Text style={styles.joinBtnText}>Scan & Join Queue</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface0, borderRadius: Radius.xl,
    padding: Spacing.lg, paddingLeft: Spacing.lg + 4, marginBottom: Spacing.lg,
    borderWidth: 1, borderColor: Colors.border,
    shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 14, elevation: 4,
    overflow: 'hidden',
  },
  cardAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 },
  eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 0.8, color: Colors.textMuted },
  shopName: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 },
  statsRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surface1, borderRadius: Radius.lg, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: Colors.border },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: { width: 1, height: 28, backgroundColor: Colors.border },
  statVal: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary },
  statLabel: { fontSize: 10, color: Colors.textMuted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 2 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.full, alignSelf: 'flex-start', marginBottom: 12 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusLabel: { fontSize: 13, fontWeight: '700' },
  viewBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: Colors.blueSoft, borderRadius: Radius.full, paddingVertical: 12 },
  viewBtnText: { color: Colors.blue, fontSize: 14, fontWeight: '700' },
  emptyMsg: { fontSize: 14, color: Colors.textSecondary, lineHeight: 20, marginBottom: 14 },
  joinBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: Colors.blue, borderRadius: Radius.full, paddingVertical: 14, shadowColor: Colors.blue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4 },
  joinBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
})
