#!/usr/bin/env bash
set -euo pipefail

# Deploy Supabase DB migrations and edge functions.
# Usage:
#  SUPABASE_ACCESS_TOKEN=<token> PROJECT_REF=rsrmfmjjbriticvdrubf ./scripts/supabase-deploy.sh

PROJECT_REF="${PROJECT_REF:-rsrmfmjjbriticvdrubf}"
TOKEN="${SUPABASE_ACCESS_TOKEN:-}"
SUPABASE_URL="${SUPABASE_URL:-}"
SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY:-}"

if [ -z "$TOKEN" ]; then
  echo "ERROR: SUPABASE_ACCESS_TOKEN is not set. Create a personal access token or set this env var."
  exit 1
fi

echo "Using project ref: $PROJECT_REF"

echo "Authenticating Supabase CLI..."
supabase login --token "$TOKEN"

echo "Linking project..."
supabase link --project-ref "$PROJECT_REF"

echo "Pushing DB migrations (including any not in remote history)..."
supabase db push --linked --include-all --yes

echo "Deploying edge functions..."
supabase functions deploy paymob-webhook --project-ref "$PROJECT_REF"
supabase functions deploy cancel-booking --project-ref "$PROJECT_REF"

echo "Deployment complete."

if [ -n "$SUPABASE_URL" ] && [ -n "$SERVICE_ROLE_KEY" ]; then
  echo "Running post-deploy verification against $SUPABASE_URL"

  echo "Checking RPC finalize_card_booking_payment (expect 404 or 200 depending on args)..."
  curl -s -o /dev/null -w "%{http_code}\n" -X POST "$SUPABASE_URL/rest/v1/rpc/finalize_card_booking_payment" \
    -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY" -d '{}' || true

  echo "Checking functions cancel-booking endpoint..."
  # Functions URL pattern: https://<project>.functions.supabase.co/<fn>
  # If PROJECT_REF is a project ref (not domain), skip constructing domain.
  if [[ "$SUPABASE_URL" =~ https?://([^.]+)\.supabase\.co ]]; then
    DOMAIN="${BASH_REMATCH[1]}"
    FN_URL="https://$DOMAIN.functions.supabase.co/cancel-booking"
    curl -s -o /dev/null -w "%{http_code}\n" -X POST "$FN_URL" -H "Authorization: Bearer $SERVICE_ROLE_KEY" -d '{}' || true
  else
    echo "Could not derive functions domain from SUPABASE_URL; skipping function check"
  fi
else
  echo "SUPABASE_URL or SERVICE_ROLE_KEY not set — skipping post-deploy verification."
fi
