/**
 * Fallback user location.
 * Coordinates are in Cairo; shops use approximate lat/lng in the same area.
 */

export const USER_LOCATION_DUMMY = {
  latitude: 30.0498,
  longitude: 31.231,
  label: 'Giza — Sheikh Zayed',
  shortLabel: 'Sheikh Zayed',
}

/** Haversine distance in kilometers */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371
  const dLat = deg2rad(lat2 - lat1)
  const dLon = deg2rad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) *
      Math.cos(deg2rad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function deg2rad(deg) {
  return (deg * Math.PI) / 180
}

export function formatDistanceKm(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`
  return `${km.toFixed(1)} km`
}

/** Rough city ETA: ~18 km/h average */
export function formatEtaFromKm(km) {
  const minutes = Math.max(5, Math.round((km / 18) * 60))
  return `${minutes} min`
}

export function distanceMetaForShop(userLat, userLng, shopLat, shopLng) {
  const km = haversineKm(userLat, userLng, shopLat, shopLng)
  return {
    distanceKm: km,
    distance: formatDistanceKm(km),
    eta: formatEtaFromKm(km),
  }
}
