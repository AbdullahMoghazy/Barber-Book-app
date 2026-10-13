const GUEST_SCOPE = 'guest'

function scopedSuffix(userId?: string | null): string {
  return userId ?? GUEST_SCOPE
}

export function favoriteShopIdsKey(userId?: string | null): string {
  return `@shortcut/favorite_shop_ids/${scopedSuffix(userId)}`
}

export function favoriteBarberIdsKey(userId?: string | null): string {
  return `@shortcut/favorite_barber_ids/${scopedSuffix(userId)}`
}

export function reviewedIdsKey(userId?: string | null): string {
  return `@shortcut/reviewed_ids/${scopedSuffix(userId)}`
}

export function reviewsKey(userId?: string | null): string {
  return `@shortcut/reviews/${scopedSuffix(userId)}`
}
