export type BookingStatus = 'confirmed' | 'cancelled' | 'completed'
export type BookingPaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'refund_required'
export type BookingPaymentMethod = 'cash' | 'card'

export interface BookingStateLike {
  dateKey: string
  status: BookingStatus
  paymentStatus: BookingPaymentStatus
  paymentMethod?: BookingPaymentMethod
}

export function isPendingCardBooking(booking: BookingStateLike): boolean {
  return booking.paymentMethod === 'card' && booking.paymentStatus === 'pending'
}

export function needsPaymentResolution(booking: BookingStateLike): boolean {
  return booking.paymentStatus === 'refund_required'
}

export function isFailedBooking(booking: BookingStateLike): boolean {
  return booking.paymentStatus === 'failed' || booking.paymentStatus === 'refunded'
}

export function canSelfCancelBooking(booking: BookingStateLike): boolean {
  return (
    booking.status === 'confirmed' &&
    !isPendingCardBooking(booking) &&
    !needsPaymentResolution(booking) &&
    !isFailedBooking(booking) &&
    !(booking.paymentMethod === 'card' && booking.paymentStatus === 'paid')
  )
}

export function isUpcomingBooking(booking: BookingStateLike, todayKey: string): boolean {
  return (
    booking.status === 'confirmed' &&
    booking.dateKey >= todayKey &&
    !isPendingCardBooking(booking) &&
    !needsPaymentResolution(booking) &&
    !isFailedBooking(booking)
  )
}

export function isPastBooking(booking: BookingStateLike, todayKey: string): boolean {
  return !isUpcomingBooking(booking, todayKey)
}

export function getBookingStatusTone(
  booking: BookingStateLike,
  todayKey: string,
): 'confirmed' | 'completed' | 'cancelled' | 'pending_payment' | 'refund_required' | 'failed' {
  if (booking.status === 'cancelled') return 'cancelled'
  if (needsPaymentResolution(booking)) return 'refund_required'
  if (isFailedBooking(booking)) return 'failed'
  if (isPendingCardBooking(booking)) return 'pending_payment'
  if (booking.status === 'completed' || booking.dateKey < todayKey) return 'completed'
  return 'confirmed'
}
