#!/usr/bin/env bash
set -euo pipefail

# Verify Supabase RPCs and Functions are reachable after deployment.
# Requires: SUPABASE_URL, SERVICE_ROLE_KEY, SUPABASE_ANON_KEY (optional), PROJECT_REF

PROJECT_REF="${PROJECT_REF:-rsrmfmjjbriticvdrubf}"
SUPABASE_URL="${SUPABASE_URL:-}"
SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY:-}"

if [ -z "$SUPABASE_URL" ] || [ -z "$SERVICE_ROLE_KEY" ]; then
  echo "ERROR: SUPABASE_URL and SERVICE_ROLE_KEY must be set for verification"
  exit 2
fi

function http_check() {
  local method=$1; shift
  local url=$1; shift
  local expected_not_404=${1:-true}

  echo "Checking $url"
  local attempt=0
  local max=5
  local wait=1
  while [ $attempt -lt $max ]; do
    attempt=$((attempt+1))
    status=$(curl -s -o /tmp/verify_body -w "%{http_code}" -X "$method" "$url" \
      -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY" -d '{}' || true)

    body=$(cat /tmp/verify_body || true)
    echo "HTTP $status (attempt $attempt)"

    if [ "$status" == "404" ]; then
      # detect Supabase 404 missing function marker
      if echo "$body" | grep -qP "NOT_FOUND|PGRST202"; then
        echo "Not found marker in response body"
      fi
    fi

    if [ "$status" != "404" ]; then
      return 0
    fi

    sleep $wait
    wait=$((wait * 2))
  done

  return 1
}

# 1) RPC finalize_card_booking_payment
RPC_URL="$SUPABASE_URL/rest/v1/rpc/finalize_card_booking_payment"
if ! http_check POST "$RPC_URL"; then
  echo "ERROR: RPC finalize_card_booking_payment appears missing or returning 404"
  exit 2
fi

# 2) Edge function cancel-booking
if [[ "$SUPABASE_URL" =~ https?://([^.]+)\.supabase\.co ]]; then
  DOMAIN="${BASH_REMATCH[1]}"
  FN_URL="https://$DOMAIN.functions.supabase.co/cancel-booking"
  if ! http_check POST "$FN_URL"; then
    echo "ERROR: Function cancel-booking appears missing or returning 404"
    exit 2
  fi
else
  echo "Could not derive functions domain from SUPABASE_URL; skipping function check"
fi

echo "Verification succeeded: RPC and function endpoints are reachable (not 404)."
