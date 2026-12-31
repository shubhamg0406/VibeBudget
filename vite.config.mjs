import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        injectRegister: null,
        // A new version waits until src/appUpdate.ts lets it in. "autoUpdate" would swap it in under an open page.
        registerType: "prompt",
        includeAssets: ["favicon.ico", "apple-touch-icon.png"],
        manifest: {
          name: "VibeBudget",
          short_name: "VibeBudget",
          description: "Personal budgeting app",
          theme_color: "#f6f0e7",
          background_color: "#f6f0e7",
          display: "standalone",
          start_url: "/",
          icons: [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          navigateFallbackDenylist: [/^\/api\//],
          clientsClaim: true,
          globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/(www.googleapis.com|sheets.googleapis.com)\//,
              handler: "NetworkOnly",
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify; file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      historyApiFallback: true,
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './tests/setup/vitest.setup.ts',
      css: true,
      // Starting the local database and large screens can take a while on a busy machine.
      hookTimeout: 60_000,
      testTimeout: 20_000,
      // Real values from .env files must never reach a test. Port 9 refuses every connection.
      env: { VITE_SUPABASE_URL: 'http://127.0.0.1:9', VITE_SUPABASE_ANON_KEY: 'local-anon-key', VITE_API_BASE_URL: '' },
      // tests/smoke is run by Playwright.
      exclude: ['**/node_modules/**', '**/.claude/**', 'tests/smoke/**'],
    },
  };
});
