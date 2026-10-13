import React, { useRef } from 'react'
import { Animated, Easing, Pressable, StyleProp, ViewStyle } from 'react-native'

interface Props {
  onPress?: () => void
  onLongPress?: () => void
  style?: StyleProp<ViewStyle>
  activeScale?: number
  disabled?: boolean
  children: React.ReactNode
}

// Gives any pressable element an immediate scale-down on press, then a
// small spring-back on release. Emil's rule: buttons must feel responsive.
export default function PressableScale({
  onPress,
  onLongPress,
  style,
  activeScale = 0.97,
  disabled,
  children,
}: Props) {
  const scale = useRef(new Animated.Value(1)).current

  const pressIn = () => {
    Animated.timing(scale, {
      toValue: activeScale,
      duration: 100,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      useNativeDriver: true,
    }).start()
  }

  const pressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      damping: 15,
      stiffness: 400,
      mass: 0.8,
    }).start()
  }

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={pressIn}
      onPressOut={pressOut}
      disabled={disabled}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  )
}
