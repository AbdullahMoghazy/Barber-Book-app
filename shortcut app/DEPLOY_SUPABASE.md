# Supabase deploy — local & CI

This file documents how to push the DB migration and deploy the edge functions for project `rsrmfmjjbriticvdrubf`.

Local (recommended)

1. Create a short-lived personal access token in Supabase with minimal scopes (e.g., `db:migrate`, `functions:deploy`) and export it:

```bash
export SUPABASE_ACCESS_TOKEN=your_token_here
export PROJECT_REF=rsrmfmjjbriticvdrubf
export SUPABASE_URL=https://<project>.supabase.co    # optional, for verification
export SERVICE_ROLE_KEY=<service_role_key>            # optional, for verification
./scripts/supabase-deploy.sh
```

2. Alternatively, run interactively:

```bash
supabase login
supabase link --project-ref rsrmfmjjbriticvdrubf
supabase db push --project-ref rsrmfmjjbriticvdrubf
supabase functions deploy paymob-webhook --project-ref rsrmfmjjbriticvdrubf
supabase functions deploy cancel-booking --project-ref rsrmfmjjbriticvdrubf
```

CI (GitHub Actions)

1. Add repository secrets in Settings → Secrets:
   - `SUPABASE_ACCESS_TOKEN` (short-lived token)
   - `SUPABASE_URL` (optional, used by verification)
   - `SUPABASE_SERVICE_ROLE_KEY` (optional, used by verification)

2. Trigger the workflow `Supabase deploy` from Actions or push to `main`/`master`.

Post-deploy verification

- The deploy script will optionally call the RPC `finalize_card_booking_payment` and the function `cancel-booking` when `SUPABASE_URL` and `SERVICE_ROLE_KEY` are provided. These checks are non-blocking and will print HTTP status codes.

Security notes

- Use short-lived tokens and minimal scopes.
- Revoke tokens after use.
- Do not paste tokens in chat or commit them to source control.

Recommendations for security & scalability

- Use separate projects/environments: `staging` for verification and `production` for live traffic.
- Use short-lived CI tokens with minimal scopes; rotate and revoke regularly.
- Store secrets in GitHub Secrets or a dedicated secrets manager (HashiCorp Vault, AWS Secrets Manager).
- Enable Row Level Security (RLS) and least-privilege policies for database access.
- Use connection pooling for Postgres (PgBouncer) to avoid connection exhaustion at scale.
- Add monitoring & alerting: error rates, function latency, queue length, and database replication lag.
- Add request-level rate limiting and webhooks signature verification (HMAC already present in `paymob-webhook`).
- Deploy edge functions behind a CDN and use caching for idempotent GETs to reduce load.
- Use background workers for heavy tasks (long-running jobs, refunds) and keep webhooks fast.
- Run schema migrations in a staging environment first and perform smoke tests before promoting to production.

