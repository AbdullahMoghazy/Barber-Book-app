/**
 * Cancellation policy — two tiers only:
 *
 *   MORE than CREDIT_WINDOW_MINUTES before appointment
 *     → promo_credit: user receives a personal promo code for the full deposit
 *
 *   WITHIN CREDIT_WINDOW_MINUTES (or appointment already passed)
 *     → none: no refund, no credit — user is warned before confirming
 *
 * There is no cash refund path. Promo codes are user-scoped so only the
 * cancelling user can redeem them.
 */

export type RefundType = 'promo_credit' | 'none'

export interface CancellationResult {
  canCancel: boolean
  refundType: RefundType
  message: string
  warningMessage?: string
}

/** Cancellations more than this many minutes before the appointment get a credit code. */
export const CREDIT_WINDOW_MINUTES = 60  // 1 hour

export function calculateCancellationPolicy(reservationTimeISO: string): CancellationResult {
  const now = new Date()
  const reservationTime = new Date(reservationTimeISO)
  const minutesBefore = (reservationTime.getTime() - now.getTime()) / (1000 * 60)

  if (minutesBefore > CREDIT_WINDOW_MINUTES) {
    return {
      canCancel: true,
      refundType: 'promo_credit',
      message: 'Your booking will be cancelled. You will receive a personal promo code for the full deposit amount, valid for 1 year.',
    }
  }

  return {
    canCancel: true,
    refundType: 'none',
    warningMessage: 'Your appointment is less than 1 hour away. Cancelling now means you forfeit your deposit — no credit will be issued.',
    message: 'Cancellations within 1 hour of the appointment are not eligible for a credit.',
  }
}
