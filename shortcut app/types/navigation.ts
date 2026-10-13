import type { ShopWithDistance } from '../data/shops'

export type RootStackParamList = {
  MainTabs: undefined
  Login: undefined
  Booking: { shop: ShopWithDistance }
  Payment: {
    shopId: string
    shopName: string
    barberId: string
    barberName: string
    serviceId?: string
    serviceIds?: string[]
    serviceLabel: string
    serviceLabels?: string[]
    servicePrice: number
    serviceDurationMin?: number
    dateKey: string
    time: string
  }
  Cancellation: { bookingId: string }
  Review: {
    bookingId: string
    shopId: string
    shopName: string
    barberName: string
    serviceLabel: string
    dateKey: string
  }
  PaymentConfirmation: {
    bookingId: string
    amount: number
    shopName: string
    serviceLabel: string
    dateKey: string
    time: string
    barberName?: string
    usedFreeFee: boolean
    feesRemaining: number | null
  }
  BookingHistory: { highlightId?: string }
  WalkIn: { shopId?: string; shopName?: string } | undefined
  ShopQueue: { shopId: string; shopName: string }
  GuestQueue: { shopId: string; shopName?: string }
  Settings: undefined
  HelpSupport: undefined
  Terms: undefined
  ChangePassword: undefined
  Map: undefined
  Points: undefined
  Favorites: undefined
  Profile: undefined
  Home: undefined
}
