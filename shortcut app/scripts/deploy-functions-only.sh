#!/usr/bin/env bash
set -euo pipefail

# Deploy only edge functions (no migrations).
# Usage:
#  SUPABASE_ACCESS_TOKEN=<token> PROJECT_REF=rsrmfmjjbriticvdrubf ./scripts/deploy-functions-only.sh

PROJECT_REF="${PROJECT_REF:-rsrmfmjjbriticvdrubf}"
TOKEN="${SUPABASE_ACCESS_TOKEN:-}"

if [ -z "$TOKEN" ]; then
  echo "ERROR: SUPABASE_ACCESS_TOKEN is not set."
  exit 1
fi

echo "Authenticating Supabase CLI..."
supabase login --token "$TOKEN"

echo "Linking project..."
supabase link --project-ref "$PROJECT_REF"

echo "Deploying edge functions..."
supabase functions deploy paymob-webhook --project-ref "$PROJECT_REF"
supabase functions deploy cancel-booking --project-ref "$PROJECT_REF"

echo "Functions deployed successfully!"
