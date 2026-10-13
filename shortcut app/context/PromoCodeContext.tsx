// PromoCodeContext — thin wrapper that delegates to Supabase RPCs.
// Previously validateCode() did a direct dbQuery on promo_codes, which now fails
// due to RLS restricting reads to user_id = auth.uid(). Use validate_promo_code()
// RPC instead (SECURITY DEFINER, can read any code).
import React, { createContext, useCallback, useContext, useMemo } from 'react'
import { auth, rpc } from '../lib/supabase'

export interface PromoCode {
  id: string
  code: string
  discount_value: number
  discount_type: 'fixed' | 'percentage'
  expires_at: string
  status: 'active' | 'used' | 'expired'
}

interface PromoCodeContextValue {
  // validateCode is called from PaymentScreen and uses the RPC directly.
  // Do not call dbQuery on promo_codes — RLS will block it.
  markUsed: (code: string) => Promise<boolean>
}

const PromoCodeContext = createContext<PromoCodeContextValue | null>(null)

export function PromoCodeProvider({ children }: { children: React.ReactNode }) {
  // markUsed goes through the redeem_promo_code RPC (SECURITY DEFINER)
  // because direct UPDATE on promo_codes is blocked by RLS for regular users.
  const markUsed = useCallback(async (code: string): Promise<boolean> => {
    try {
      const session = await auth.getSession()
      if (!session) return false
      const { data } = await rpc<{ ok: boolean; error?: string }>(
        'redeem_promo_code',
        { p_code: code.trim().toUpperCase(), p_user_id: session.user.id },
        session.access_token,
      )
      return !!data?.ok
    } catch { return false }
  }, [])

  const value = useMemo(() => ({ markUsed }), [markUsed])

  return <PromoCodeContext.Provider value={value}>{children}</PromoCodeContext.Provider>
}

export function usePromoCode(): PromoCodeContextValue {
  const ctx = useContext(PromoCodeContext)
  if (!ctx) throw new Error('usePromoCode must be used within PromoCodeProvider')
  return ctx
}
