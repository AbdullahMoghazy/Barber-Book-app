import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'

const SUPABASE_URL       = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY   = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
// Anon key is used only for JWT verification — sending SERVICE_ROLE_KEY as
// the apikey header in a user-facing auth call would unnecessarily expose it.
const SUPABASE_ANON_KEY  = Deno.env.get('SUPABASE_ANON_KEY')!

// Fail fast at startup if ALLOWED_ORIGIN is missing — a wildcard fallback would
// let any website trigger account deletion on a user's behalf.
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN')
if (!ALLOWED_ORIGIN) throw new Error('[delete-account] ALLOWED_ORIGIN env var is required')

const CORS = {
  'Access-Control-Allow-Origin':  ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: CORS })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  const accessToken = authHeader.slice(7)

  // Verify the token using the anon key — the user's JWT is validated by Supabase's
  // auth service, which only requires the anon key. SERVICE_ROLE_KEY is reserved
  // for the admin delete call below.
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'apikey': SUPABASE_ANON_KEY,
    },
  })

  if (!userRes.ok) {
    return new Response(JSON.stringify({ error: 'Invalid or expired token' }), { status: 401, headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  const userData = await userRes.json()
  const userId: string | undefined = userData?.id
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Could not identify user' }), { status: 400, headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  // Delete the user via the Supabase admin API.
  // FK cascades in the DB handle deletion of bookings, profiles, etc.
  const deleteRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    method: 'DELETE',
    headers: {
      'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
      'apikey': SERVICE_ROLE_KEY,
    },
  })

  if (!deleteRes.ok) {
    console.error(JSON.stringify({ fn: 'delete-account', error: 'admin delete failed', context: { userId, status: deleteRes.status, body: await deleteRes.text() } }))
    return new Response(JSON.stringify({ error: 'Account deletion failed. Please contact support.' }), { status: 500, headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
})
