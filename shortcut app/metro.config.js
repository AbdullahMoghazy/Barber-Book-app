const path = require("path");

/** @type {import('expo/metro-config').MetroConfig} */
let config;

if (process.env.EAS_BUILD_PLATFORM) {
  // EAS Build: Sentry's Metro plugin adds debug IDs to source maps.
  const { getSentryExpoConfig } = require("@sentry/react-native/metro");
  config = getSentryExpoConfig(__dirname);
} else {
  // Local dev / Expo Go: getSentryExpoConfig is intentionally skipped because
  // its internal resolveRequest overrides conflict with the noop alias below,
  // allowing NativeRNSentry.js (which calls TurboModuleRegistry.getEnforcing)
  // to be evaluated before our redirect can intercept it.
  const { getDefaultConfig } = require("expo/metro-config");
  config = getDefaultConfig(__dirname);

  const noopPath = path.resolve(__dirname, "lib/sentry-noop.js");
  config.resolver = {
    ...config.resolver,
    resolveRequest: (context, moduleName, platform) => {
      if (
        moduleName === "@sentry/react-native" ||
        moduleName.startsWith("@sentry/react-native/")
      ) {
        return { type: "sourceFile", filePath: noopPath };
      }
      return context.resolveRequest(context, moduleName, platform);
    },
  };
}

module.exports = config;