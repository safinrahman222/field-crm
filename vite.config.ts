import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Vite build configuration for the Field Employee CRM PWA.
 *
 * PWA strategy (design §1.2 / §5):
 *  - generateSW builds a Workbox service worker that precaches the app shell.
 *  - `manifest: false` because we keep a hand-authored, versioned static manifest
 *    at public/manifest.webmanifest and link it from index.html. This avoids the
 *    plugin overwriting our icon declarations.
 *  - Runtime caching for Supabase reads keeps the "day pack" available offline;
 *    network-first so fresh data wins when online.
 *  - registerType 'autoUpdate' shows an "update available" prompt via useRegisterSW.
 */
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      includeAssets: ['icons/*.png', 'offline.html'],
      workbox: {
        navigateFallback: '/offline.html',
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            // Supabase REST/Auth/Storage reads: network-first, offline falls back to cache.
            urlPattern: ({ url }) => url.hostname.endsWith('.supabase.co'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'crm-supabase-cache',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
