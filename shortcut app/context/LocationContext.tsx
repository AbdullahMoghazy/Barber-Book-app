import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import * as Location from 'expo-location'

export interface UserLocation {
  latitude: number
  longitude: number
  label: string
  shortLabel: string
}

interface LocationContextValue {
  location: UserLocation | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
}

const LocationContext = createContext<LocationContextValue | null>(null)

// Simple reverse geocoding: map coordinates to approximate area names
const AREA_MAP: Array<{
  name: string
  shortName: string
  centerLat: number
  centerLng: number
  radius: number
}> = [
  { name: 'Sheikh Zayed, Giza', shortName: 'Sheikh Zayed', centerLat: 30.0498, centerLng: 31.231, radius: 2 },
  { name: 'New Cairo', shortName: 'New Cairo', centerLat: 30.0131, centerLng: 31.3589, radius: 5 },
  { name: 'Helwan', shortName: 'Helwan', centerLat: 29.8638, centerLng: 31.3371, radius: 4 },
  { name: 'Downtown Cairo', shortName: 'Downtown', centerLat: 30.0444, centerLng: 31.2357, radius: 2 },
  { name: 'Nasr City', shortName: 'Nasr City', centerLat: 30.1054, centerLng: 31.3354, radius: 3 },
  { name: 'Maadi', shortName: 'Maadi', centerLat: 29.9664, centerLng: 31.2386, radius: 3 },
  { name: '6th of October City', shortName: '6th October', centerLat: 30.0206, centerLng: 30.8381, radius: 6 },
]

function getDistanceFromPoint(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371 // km
  const dLat = (lat2 - lat1) * (Math.PI / 180)
  const dLon = (lon2 - lon1) * (Math.PI / 180)
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function getAreaFromCoordinates(lat: number, lng: number): { name: string; shortName: string } {
  let closest = AREA_MAP[0]
  let minDistance = getDistanceFromPoint(lat, lng, closest.centerLat, closest.centerLng)

  for (const area of AREA_MAP) {
    const distance = getDistanceFromPoint(lat, lng, area.centerLat, area.centerLng)
    if (distance < minDistance) {
      minDistance = distance
      closest = area
    }
  }

  // If the nearest known area is more than 30 km away, the user is likely
  // outside Greater Cairo — show a generic coordinate-based label instead
  // of silently reporting the wrong neighborhood.
  if (minDistance > 30) {
    const latStr = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`
    const lngStr = `${Math.abs(lng).toFixed(2)}°${lng >= 0 ? 'E' : 'W'}`
    return { name: `${latStr}, ${lngStr}`, shortName: 'Current location' }
  }

  return { name: closest.name, shortName: closest.shortName }
}

const FALLBACK_LOCATION: UserLocation = {
  latitude: 30.0498,
  longitude: 31.231,
  label: 'Sheikh Zayed, Giza',
  shortLabel: 'Sheikh Zayed',
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useState<UserLocation | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const requestLocationPermission = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)

      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') {
        setError('Location permission denied. Enable it in Settings to see nearby shops.')
        setLocation(null)   // null = denied; UI should prompt, not silently lie
        setLoading(false)
        return
      }

      const currentLocation = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      })

      const { latitude, longitude } = currentLocation.coords
      const { name, shortName } = getAreaFromCoordinates(latitude, longitude)

      setLocation({
        latitude,
        longitude,
        label: name,
        shortLabel: shortName,
      })
      setError(null)
    } catch (err) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[LocationContext]', err)
      setError('Could not fetch location')
      setLocation(null)   // don't silently set a fake location
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    requestLocationPermission()
  }, [])

  const refresh = useCallback(async () => {
    await requestLocationPermission()
  }, [requestLocationPermission])

  const value = useMemo<LocationContextValue>(
    () => ({ location, loading, error, refresh }),
    [location, loading, error, refresh],
  )

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}

export function useLocation(): LocationContextValue {
  const ctx = useContext(LocationContext)
  if (!ctx) throw new Error('useLocation must be used within LocationProvider')
  return ctx
}
