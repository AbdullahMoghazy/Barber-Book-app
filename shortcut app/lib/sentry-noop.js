// No-op stub for @sentry/react-native used in local/Expo Go builds.
// Metro aliases this file in place of the real SDK when native modules
// are not available (see metro.config.js resolveRequest).
// EAS Build bypasses this alias and uses the real native SDK.
module.exports = {
  init: () => {},
  wrap: (component) => component,
  captureException: () => {},
  captureMessage: () => {},
  setUser: () => {},
  setTag: () => {},
  addBreadcrumb: () => {},
  withScope: (fn) => fn({ setTag: () => {}, setExtra: () => {} }),
};
