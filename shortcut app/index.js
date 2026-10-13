import { registerRootComponent } from 'expo';
import App from './App';
import Sentry from './lib/sentry';

// No-ops in Expo Go; active in production / dev-client builds.
Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.2,
});

registerRootComponent(Sentry.wrap(App));
