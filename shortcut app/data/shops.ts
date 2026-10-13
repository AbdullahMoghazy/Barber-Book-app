import { distanceMetaForShop } from './location'
import { ALL_SERVICES } from './services'
import type { Service } from './services'
import { dbQuery, rpc } from '../lib/supabase'

export interface Barber {
  id: string
  name: string
  photo: string
  rating: number
  reviewCount: number
  specialties: string[]
  gender: 'male' | 'female' | 'unisex'
  availability: { label: string; slots: string[]; days: string }
}

export interface Shop {
  id: string; name: string; location: string; latitude: number; longitude: number
  rating: number; reviewCount: number; isOpen: boolean; priceRange: string
  zahma: 'Low' | 'Medium' | 'High'; hours: string; image: string
  gender: 'male' | 'female' | 'unisex'; serviceCatalog: Service[]
  reviewsPreview: { author: string; rating: number; text: string; at: string }[]
  barbers: Barber[]
}

export interface ShopWithDistance extends Shop {
  distanceKm: number; distance: string; eta: string
}

export interface ParsedQueueQrPayload {
  shopId: string
  shopName?: string
}

// All shops come from the database. This array is intentionally empty — the
// admin dashboard controls which shops exist. ShopsContext calls setShopCache
// after each successful fetch so getShopById / getShopsWithDistances stay
// in sync without requiring React context everywhere.
export const SHOPS: Shop[] = []

// ── Module-level shop cache ───────────────────────────────────────────────────
// Populated by ShopsContext after every successful DB fetch.

let _shopCache: Shop[] = []

export function setShopCache(shops: Shop[]): void {
  _shopCache = shops
}

export async function loadBarberSlotsMapForDate(
  barberIds: string[],
  dateKey: string,
): Promise<Record<string, { slot: string; isBooked: boolean }[]>> {
  if (barberIds.length === 0) return {}
  try {
    const { data } = await rpc<{ barber_id: string; slot: string; is_booked: boolean }[]>(
      'get_slots_for_date',
      { p_barber_ids: barberIds, p_date_key: dateKey },
    )
    const rows = (Array.isArray(data) ? data : data ? [data] : []) as {
      barber_id: string
      slot: string
      is_booked: boolean
    }[]
    const grouped: Record<string, { slot: string; isBooked: boolean }[]> = {}
    for (const row of rows) {
      if (!grouped[row.barber_id]) grouped[row.barber_id] = []
      grouped[row.barber_id].push({ slot: row.slot.slice(0, 5), isBooked: row.is_booked })
    }
    return grouped
  } catch {
    return {}
  }
}

// Load all booked slots for a barber on a date.
// Uses the bulk slot RPC so a card booking only appears booked after the slot
// is actually claimed in barber_availability.
export async function loadBarberSlotsForDate(
  barberId: string,
  dateKey: string,
): Promise<{ slot: string; isBooked: boolean }[]> {
  const grouped = await loadBarberSlotsMapForDate([barberId], dateKey)
  return grouped[barberId] ?? []
}

function parseHoursToMinutePair(hours: string): [number, number] | null {
  if (!hours || /closed/i.test(hours)) return null
  // 24h: "9:00 - 21:00"
  const m24 = hours.match(/(\d{1,2}):(\d{2})\s*[–\-]\s*(\d{1,2}):(\d{2})/)
  if (m24) return [parseInt(m24[1]) * 60 + parseInt(m24[2]), parseInt(m24[3]) * 60 + parseInt(m24[4])]
  // 12h: "9:00 AM - 10:00 PM" or "9AM-10PM"
  const m12 = hours.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*[–\-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i)
  if (m12) {
    let oh = parseInt(m12[1]), om = parseInt(m12[2] ?? '0')
    let ch = parseInt(m12[4]), cm = parseInt(m12[5] ?? '0')
    if (/pm/i.test(m12[3]) && oh !== 12) oh += 12
    if (/am/i.test(m12[3]) && oh === 12) oh = 0
    if (/pm/i.test(m12[6]) && ch !== 12) ch += 12
    if (/am/i.test(m12[6]) && ch === 12) ch = 0
    return [oh * 60 + om, ch * 60 + cm]
  }
  return null
}

export function computeIsOpen(hours: string): boolean {
  const pair = parseHoursToMinutePair(hours)
  if (!pair) return false
  const current = new Date().getHours() * 60 + new Date().getMinutes()
  return current >= pair[0] && current < pair[1]
}

export function getShopById(id: string): Shop | null {
  const shop = _shopCache.find(s => s.id === id) ?? null
  if (!shop) return null
  return { ...shop, isOpen: computeIsOpen(shop.hours) }
}

export function getShopsForGender(gender: 'male' | 'female', source = _shopCache): Shop[] {
  return source.filter(s => s.gender === gender || s.gender === 'unisex')
}

export function getBarberByIds(shopId: string, barberId: string, source = _shopCache): Barber | null {
  const shop = source.find(s => s.id === shopId) ?? getShopById(shopId)
  return shop?.barbers.find(b => b.id === barberId) ?? null
}

export function getShopsWithDistances(
  gender: 'male' | 'female' = 'male',
  userLat?: number | null,
  userLng?: number | null,
  source = _shopCache,
): ShopWithDistance[] {
  const hasPreciseLocation = typeof userLat === 'number' && typeof userLng === 'number'
  const withDistances = getShopsForGender(gender, source).map(shop => {
    if (!hasPreciseLocation) {
      return { ...shop, distanceKm: Number.POSITIVE_INFINITY, distance: '', eta: '', isOpen: computeIsOpen(shop.hours) }
    }
    const { distanceKm, distance, eta } = distanceMetaForShop(userLat, userLng, shop.latitude, shop.longitude)
    return { ...shop, distanceKm, distance, eta, isOpen: computeIsOpen(shop.hours) }
  })
  return hasPreciseLocation ? withDistances.sort((a, b) => a.distanceKm - b.distanceKm) : withDistances
}

// ── DB row types ──────────────────────────────────────────────────────────────

interface ShopRow {
  id: string; name: string; location: string
  lat: number; lng: number
  rating: number; review_count: number
  price_range: string; zahma: string; hours: string
  image_url: string; gender: string
}

interface BarberRow {
  id: string; shop_id: string; name: string
  photo_url: string; rating: number; review_count: number
  specialties: string[]; gender_filter: string
  avail_label: string; avail_days: string; avail_slots: string[]
}

function mapBarberRow(b: BarberRow): Barber {
  return {
    id: b.id, name: b.name,
    photo: b.photo_url ?? '',
    rating: b.rating, reviewCount: b.review_count,
    specialties: b.specialties ?? [],
    gender: (b.gender_filter ?? 'male') as Barber['gender'],
    availability: {
      label: b.avail_label ?? 'Today',
      slots: b.avail_slots ?? [],
      days:  b.avail_days  ?? 'Mon–Sun',
    },
  }
}

function mapShopRow(row: ShopRow, barbers: Barber[]): Shop {
  const gender = (row.gender ?? 'male') as Shop['gender']
  const serviceCatalog = ALL_SERVICES.filter(s => s.gender === gender || s.gender === 'unisex')
  return {
    id: row.id, name: row.name, location: row.location,
    latitude: row.lat, longitude: row.lng,
    rating: row.rating, reviewCount: row.review_count,
    isOpen: computeIsOpen(row.hours),
    priceRange: row.price_range ?? '',
    zahma: (row.zahma ?? 'Low') as Shop['zahma'],
    hours: row.hours ?? '',
    image: row.image_url ?? '',
    gender,
    serviceCatalog,
    reviewsPreview: [],
    barbers,
  }
}

// Fetches live shop + barber data from Supabase.
// Throws on backend failure so the caller can preserve stale cached data.
export async function loadShops(): Promise<Shop[]> {
  const [shopRes, barberRes] = await Promise.all([
    dbQuery<ShopRow>('shops', {
      is_active: 'eq.true',
      select: 'id,name,location,lat,lng,rating,review_count,price_range,zahma,hours,image_url,gender',
      order: 'name.asc',
    }),
    dbQuery<BarberRow>('barbers', {
      is_active: 'eq.true',
      select: 'id,shop_id,name,photo_url,rating,review_count,specialties,gender_filter,avail_label,avail_days,avail_slots',
      order: 'name.asc',
    }),
  ])

  if (shopRes.error) throw new Error(shopRes.error.message)
  if (barberRes.error) throw new Error(barberRes.error.message)

  const barbersByShop: Record<string, Barber[]> = {}
  for (const b of barberRes.data ?? []) {
    if (!barbersByShop[b.shop_id]) barbersByShop[b.shop_id] = []
    barbersByShop[b.shop_id].push(mapBarberRow(b))
  }

  return (shopRes.data ?? []).map(row => mapShopRow(row, barbersByShop[row.id] ?? []))
}

export function filterShops(shops: ShopWithDistance[], query: string): ShopWithDistance[] {
  const q = query.trim().toLowerCase()
  if (!q) return shops
  return shops.filter(s => {
    const hay = [s.name, s.location, s.priceRange, ...s.serviceCatalog.map(x => x.label)].join(' ').toLowerCase()
    return hay.includes(q)
  })
}

export function getWalkInQrPayload(shopId: string, shopName?: string): string {
  const params = new URLSearchParams({ shopId })
  if (shopName) params.set('shopName', shopName)
  return `https://shortcutapp.co/queue?${params.toString()}`
}

export function parseQueueQrPayload(payload: string): ParsedQueueQrPayload | null {
  try {
    const url = new URL(payload)
    const shopId = url.searchParams.get('shopId')?.trim()
    const shopName = url.searchParams.get('shopName')?.trim() || undefined
    if (!shopId) return null

    const isUniversalQueueLink =
      url.protocol === 'https:' &&
      url.host === 'shortcutapp.co' &&
      url.pathname === '/queue'

    const isLegacyShortcutLink =
      url.protocol === 'shortcut:' &&
      (url.host === 'queue' || url.host === 'walkin') &&
      (!url.pathname || url.pathname === '/')

    if (!isUniversalQueueLink && !isLegacyShortcutLink) return null
    return { shopId, shopName }
  } catch {
    return null
  }
}

export function barberOffersService(barber: Barber, serviceLabel: string): boolean {
  if (!serviceLabel || !barber?.specialties?.length) return true
  const want = serviceLabel.trim().toLowerCase()
  return barber.specialties.some(s => s.toLowerCase() === want)
}
