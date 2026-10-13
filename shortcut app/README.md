# Shortcut - Premium Grooming Booking App

> Book barbers, salons and beauty studios. Minimal. Premium. Cross-gender.

A React Native mobile app built with Expo, Supabase, and TypeScript for booking grooming services across gender categories.

---

## Features

- **Authentication**: Supabase Auth with secure session management (expo-secure-store)
- **Booking System**: Real-time slot availability with server-side queue management
- **Gender-Aware**: Toggle between male/female/unisex service categories
- **Live Queue**: Real-time queue position updates with polling
- **Promotions**: Dynamic promo code system with server-side validation
- **Cancellation Policy**: Tiered refunds (full refund > 24h, credit 1-24h, none < 1h)
- **Photo Upload**: Users can upload profile photos to Supabase Storage
- **Offline Support**: Local-first booking state with AsyncStorage
- **Maps Integration**: Shop locator with distance/ETA calculation

---

## Tech Stack

- **Frontend**: React Native 0.81 (Expo SDK 54)
- **Language**: TypeScript + JavaScript (mixed, being migrated to full TS)
- **State Management**: Context API + AsyncStorage
- **Backend**: Supabase (PostgreSQL, Auth, Storage, REST API)
- **Navigation**: React Navigation v7
- **Security**: expo-secure-store for tokens, RLS policies, SECURITY DEFINER RPCs

---

## Project Structure

```
shortcut/
├── App.tsx                   # Root navigator with auth guard
├── lib/
│   └── supabase.ts          # Supabase client + RPC wrappers
├── context/
│   ├── AuthContext.tsx      # Auth state, session management
│   ├── BookingContext.tsx   # Booking state + optimistic updates
│   ├── QueueContext.tsx     # Queue polling + position tracking
│   ├── PromoCodeContext.tsx # Promo code RPC handlers
│   └── [other contexts]
├── screens/                  # UI screens (mostly TypeScript)
├── components/              # Reusable UI components
├── data/                    # Static data (shops, services) + utils
├── lib/                     # Utilities (Supabase client)
├── logic/                   # Business logic (cancellation rules)
└── theme/                   # Design tokens (colors, spacing)
```

---

## Setup

### ⚠️ Credential Rotation (read before first deploy)

The `.env` file must never be committed. If it was ever pushed to a public or shared
repository, rotate your Supabase anon key immediately:

1. Open your project in [Supabase Dashboard → Settings → API](https://supabase.com/dashboard/project/_/settings/api)
2. Under **Project API keys**, click **Regenerate** next to the anon key
3. Update `.env` (locally) and all EAS build secrets with the new key
4. The old key is invalidated immediately on regeneration

Copy the example file to get started:
```bash
cp .env.example .env
# Fill in your real credentials — never commit .env
```

---

## Getting Started

### Prerequisites
- Node.js 16+
- Expo CLI: `npm install -g expo-cli`
- Supabase account with PostgreSQL database

### Installation

```bash
# Install dependencies
npm install

# Set up environment variables
cp .env.example .env
# Edit .env with your Supabase credentials

# Start dev server
npm start

# Run on iOS simulator
npm run ios

# Run on Android emulator
npm run android
```

### Environment Setup

Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

```
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
EXPO_PUBLIC_SENTRY_DSN=your-sentry-dsn
```

For EAS builds, set these in `eas.json` or the EAS Dashboard (recommended):
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

---

## Database Setup

1. Run migrations in order:
   - `supabase_migration.sql` (v1 - initial schema)
   - `supabase_migration_v2.sql` (v2 - features)
   - `supabase_migration_v3.sql` (v3 - optimizations)
   - `supabase_migration_v4_final.sql` (v4 - security fixes + RLS)

2. Enable `pg_cron` extension in Supabase Dashboard → Extensions

3. Seed test data (optional):
   ```sql
   INSERT INTO public.shops (...) VALUES (...);
   INSERT INTO public.barbers (...) VALUES (...);
   ```

### Key Tables

- `auth.users` - Supabase Auth users
- `profiles` - User profiles (full_name, photo_uri, role)
- `shops` - Shop directory with location/hours
- `barbers` - Individual barbers with specialties
- `bookings` - Customer reservations
- `queue_entries` - Real-time queue positions
- `promo_codes` - Promotional codes with expiry
- `barber_availability` - Slot availability (atomic booking)

### Security Policies (RLS)

- `queue_entries.insert`: Auth required (`auth.uid() = user_id`)
- `promo_codes.select`: User-scoped (`auth.uid() = user_id`)
- `barber_availability.update`: Blocked for clients (use `book_barber_slot()` RPC)
- `support_tickets.select`: Auth required

---

## Deployment

### EAS Build & Submit

```bash
# Install EAS CLI
npm install -g eas-cli

# Configure
eas build:configure

# Build for iOS (requires Apple Developer account)
eas build --platform ios --profile production

# Build for Android
eas build --platform android --profile production

# Submit to App Store
eas submit --platform ios

# Submit to Google Play
eas submit --platform android
```

---

## Google Play Console — Data Safety (required before submission)

Before submitting to Google Play, complete the **Data Safety** section in the Play Console.
The following data types are collected by Shortcut and must be declared:

| Data type | Purpose | Shared with third parties? |
|---|---|---|
| Name | Account management, booking display | No |
| Email address | Authentication | No |
| Phone number | Queue management, shop communications | Shop only |
| Precise location | Find nearby shops | No |
| Payment info (deposit amount) | Booking confirmation | No |

Steps: Play Console → App content → Data safety → Start.

---

## Known Issues & TODOs

### Before Production Launch

- [ ] Validate push notifications end-to-end on physical device builds
- [ ] Add real Google Maps API key
- [ ] Set up payment processing (Stripe integration)
- [ ] Configure email confirmations (Supabase templates)
- [ ] Add in-app chat with barbers

### Tech Debt

- [ ] Finish TypeScript migration (WalkInScreen, ShopQueueScreen, data files)
- [ ] Migrate remaining Context files from .js to .tsx
- [ ] Add E2E tests (Detox)
- [ ] Localize to Arabic for Egypt market

### Performance

- [ ] Lazy-load shop images
- [ ] Memoize expensive selectors
- [ ] Implement pagination for booking history
- [ ] Cache barber availability for 30 seconds

---

## Security Checklist

- [x] Root auth guard (RootNavigator) prevents access to protected routes
- [x] Promo code validation via SECURITY DEFINER RPC
- [x] Server-side slot booking via RPC (prevents race conditions)
- [x] Session tokens in secure storage (expo-secure-store)
- [x] Idle logout (48 hours)
- [x] Server-side cancellation credit generation
- [x] RLS policies on all user-scoped tables
- [ ] Add rate limiting on auth endpoints
- [ ] Implement CSRF protection for sign-in forms
- [ ] Add device fingerprinting to session validation

---

## License

Proprietary - All rights reserved
