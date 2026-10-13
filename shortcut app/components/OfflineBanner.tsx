import React, { useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet, Text } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import NetInfo from '@react-native-community/netinfo'

export default function OfflineBanner() {
  const [offline, setOffline] = useState(false)
  const [wasOffline, setWasOffline] = useState(false)
  const slideAnim = useRef(new Animated.Value(-60)).current
  const insets = useSafeAreaInsets()

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      const isConnected = state.isConnected ?? true
      setOffline(prev => {
        if (prev && isConnected) setWasOffline(true)
        return !isConnected
      })
    })
    return () => unsubscribe()
  }, [])

  // Show banner when offline; show brief "Back online" when reconnected
  const visible = offline || wasOffline

  useEffect(() => {
    Animated.timing(slideAnim, {
      toValue: visible ? 0 : -60,
      duration: 280,
      useNativeDriver: true,
    }).start()
    if (wasOffline && !offline) {
      const t = setTimeout(() => setWasOffline(false), 2500)
      return () => clearTimeout(t)
    }
  }, [visible, offline, wasOffline])

  if (!visible) return null

  return (
    <Animated.View
      style={[
        styles.banner,
        offline ? styles.bannerOffline : styles.bannerOnline,
        { top: insets.top, transform: [{ translateY: slideAnim }] },
      ]}
      pointerEvents="none"
    >
      <Ionicons
        name={offline ? 'cloud-offline-outline' : 'checkmark-circle-outline'}
        size={14}
        color="#fff"
      />
      <Text style={styles.text}>
        {offline ? 'No internet connection' : 'Back online'}
      </Text>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  bannerOffline: { backgroundColor: '#1f2937' },
  bannerOnline: { backgroundColor: '#16a34a' },
  text: { fontSize: 13, fontWeight: '600', color: '#fff' },
})
