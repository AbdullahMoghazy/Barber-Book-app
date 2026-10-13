// app.config.js
// Env vars are read directly via process.env.EXPO_PUBLIC_* at build time;
// set them in .env locally or as EAS secrets in production.
// Sentry is already declared in app.json plugins — do not add it here again.
module.exports = ({ config }) => ({
  ...config,
  plugins: [
    ...(config.plugins || []),
    'expo-font',
    'expo-secure-store',
  ],
})
