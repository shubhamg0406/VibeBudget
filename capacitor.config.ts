import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.vibebudget.app",
  appName: "VibeBudget",
  webDir: "dist",
  backgroundColor: "#f6f0e7",
  server: { androidScheme: "https" },
  plugins: {
    // Dark icons on the light app, whatever the phone's own theme is.
    SystemBars: { style: "LIGHT" },
    SplashScreen: {
      launchShowDuration: 2000,
      backgroundColor: "#f6f0e7",
      androidSplashResourceName: "splash",
      showSpinner: false,
    },
  },
};

export default config;
