// Metro routes @sentry/react-native → lib/sentry-noop.js in local / Expo Go
// builds (see metro.config.js). In EAS builds the real native SDK is used.
// No runtime guard is needed — Metro handles the aliasing at bundle time.
type SentryType = {
  init: (options: Record<string, unknown>) => void
  wrap: <T>(component: T) => T
  captureException: (error: unknown) => void
  captureMessage: (msg: string) => void
  setUser: (user: Record<string, unknown> | null) => void
  setTag: (key: string, value: string) => void
  addBreadcrumb: (breadcrumb: Record<string, unknown>) => void
  withScope: (fn: (scope: { setTag: (k: string, v: string) => void; setExtra: (k: string, v: unknown) => void }) => void) => void
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const S: SentryType = require('@sentry/react-native')
export default S
