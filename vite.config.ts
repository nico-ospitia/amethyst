import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

// Relative base so the same build works at https://<user>.github.io/<repo>/ or any other path.
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeManifestIcons: false,
      manifest: {
        name: 'Amethyst — Workout Log',
        short_name: 'Amethyst',
        description: 'Log workouts set by set, track progress and export to Strava.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#4316b0',
        theme_color: '#0a0610',
        icons: [
          { src: 'icons/logo-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/logo-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/logo-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell, data (exercises, 3D body and its hairstyles), the opening and list thumbnails are precached so the app works fully offline.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}', 'data/*.json', 'data/*.bin', 'data/hair/*.bin', 'img/opening/*.webp', 'img/ex/*/t.webp'],
        // the ones only the phone uses, when the app is put on it
        globIgnores: ['icons/logo-{180,192,512,maskable-512}.png'],
        // They're stored one after the other, and it takes minutes. First the opening, which plays as soon as its last one is there (public/opening.js).
        manifestTransforms: [
          (files) => {
            const opening = files.filter((f) => f.url.startsWith('img/opening/')).sort((a, b) => (a.url < b.url ? -1 : 1))
            return { manifest: [...opening, ...files.filter((f) => !opening.includes(f))] }
          },
        ],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Full-size exercise photos: cached the first time they are viewed.
            urlPattern: ({ url }) => /\/img\/ex\/[^/]+\/[01]\.webp$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'exercise-photos-v2', expiration: { maxEntries: 2000 } },
          },
        ],
      },
    }),
  ],
  // the app, the pages anybody can read without an account (Google asks for them), and the one that the link of an email opens
  build: { target: 'es2022', sourcemap: false, rolldownOptions: { input: ['index.html', 'about.html', 'privacy.html', 'terms.html', 'verify.html'] } },
})
