import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useAuth } from './AuthContext'
import { favoriteBarberIdsKey, favoriteShopIdsKey } from '../lib/localDataKeys'

interface FavoritesContextValue {
  favoriteIds: Set<string>
  toggleFavorite: (shopId: string) => void
  isFavorite: (shopId: string) => boolean
  removeFavorite: (shopId: string) => void
  favoriteCount: number
  followedBarberIds: Set<string>
  followBarberCount: number
  toggleFollowBarber: (barberId: string) => void
  isFollowingBarber: (barberId: string) => boolean
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null)

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set())
  const [followedBarberIds, setFollowedBarberIds] = useState<Set<string>>(() => new Set())
  const shopsKey = favoriteShopIdsKey(user?.id)
  const barbersKey = favoriteBarberIdsKey(user?.id)

  // Hydrate from user-scoped storage so account switches do not leak favorites.
  useEffect(() => {
    let cancelled = false
    setFavoriteIds(new Set())
    setFollowedBarberIds(new Set())
    AsyncStorage.multiGet([shopsKey, barbersKey])
      .then(([[, shops], [, barbers]]) => {
        if (cancelled) return
        if (shops) setFavoriteIds(new Set(JSON.parse(shops)))
        if (barbers) setFollowedBarberIds(new Set(JSON.parse(barbers)))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [shopsKey, barbersKey])

  const toggleFavorite = useCallback((shopId: string) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev)
      if (next.has(shopId)) next.delete(shopId)
      else next.add(shopId)
      AsyncStorage.setItem(shopsKey, JSON.stringify([...next])).catch(() => {})
      return next
    })
  }, [shopsKey])

  const isFavorite = useCallback(
    (shopId: string) => favoriteIds.has(shopId),
    [favoriteIds],
  )

  const removeFavorite = useCallback((shopId: string) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev)
      next.delete(shopId)
      AsyncStorage.setItem(shopsKey, JSON.stringify([...next])).catch(() => {})
      return next
    })
  }, [shopsKey])

  const toggleFollowBarber = useCallback((barberId: string) => {
    setFollowedBarberIds((prev) => {
      const next = new Set(prev)
      if (next.has(barberId)) next.delete(barberId)
      else next.add(barberId)
      AsyncStorage.setItem(barbersKey, JSON.stringify([...next])).catch(() => {})
      return next
    })
  }, [barbersKey])

  const isFollowingBarber = useCallback(
    (barberId: string) => followedBarberIds.has(barberId),
    [followedBarberIds],
  )

  const value = useMemo<FavoritesContextValue>(
    () => ({
      favoriteIds,
      toggleFavorite,
      isFavorite,
      removeFavorite,
      favoriteCount: favoriteIds.size,
      followedBarberIds,
      followBarberCount: followedBarberIds.size,
      toggleFollowBarber,
      isFollowingBarber,
    }),
    [favoriteIds, toggleFavorite, isFavorite, removeFavorite,
     followedBarberIds, toggleFollowBarber, isFollowingBarber],
  )

  return (
    <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>
  )
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesContext)
  if (!ctx) throw new Error('useFavorites must be used within FavoritesProvider')
  return ctx
}
