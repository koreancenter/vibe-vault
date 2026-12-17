import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Inlines the entry stylesheet into index.html so CSS no longer blocks first render.
const inlineEntryCss = (): Plugin => ({
  name: 'inline-entry-css',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const html = bundle['index.html'];
    if (!html || html.type !== 'asset') return;
    let source = String(html.source);
    for (const [name, asset] of Object.entries(bundle)) {
      if (asset.type !== 'asset' || !name.endsWith('.css')) continue;
      const link = new RegExp(`<link[^>]*rel="stylesheet"[^>]*href="[^"]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`);
      if (!link.test(source)) continue;
      source = source.replace(link, () => `<style>${String(asset.source)}</style>`);
      delete bundle[name];
    }
    html.source = source;
  },
});

// Fails the production client build if any browser module accidentally imports local-only server code.
const blockServerImportsInClientBuild = (): Plugin => {
  const serverDir = path.resolve(__dirname, 'src/server') + path.sep;
  const serverEntry = path.resolve(__dirname, 'server.ts').replace(/\.ts$/, '');
  const serverSecurityFile = path.resolve(__dirname, 'src/security/serverSecurity.ts').replace(/\.ts$/, '');
  const blockedPackages = new Set(['express', 'dotenv', 'dotenv/config']);

  return {
    name: 'block-server-imports-in-client-build',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      if (blockedPackages.has(source)) {
        this.error(
          `Server-only package "${source}" cannot be bundled into the production client build (imported by ${importer ?? 'unknown'}).`,
        );
      }
      if (!importer) return null;
      const resolved = source.startsWith('.')
        ? path.resolve(path.dirname(importer), source)
        : source.startsWith('@/')
          ? path.resolve(__dirname, source.slice(2))
          : null;
      if (!resolved) return null;
      const normalized = resolved.replace(/\.[cm]?[jt]sx?$/, '');
      if (
        normalized.startsWith(serverDir)
        || normalized === serverDir.slice(0, -1)
        || normalized === serverEntry
        || normalized === serverSecurityFile
      ) {
        this.error(
          `Local-only server module "${source}" cannot be bundled into the production client build (imported by ${importer}).`,
        );
      }
      return null;
    },
  };
};

export default defineConfig(({ command }) => ({
  define: command === 'build' ? { 'process.env.NODE_ENV': JSON.stringify('production') } : undefined,
  esbuild: {
    drop: ['console', 'debugger'],
    legalComments: 'none',
  },
  base: '/',
  plugins: [
    blockServerImportsInClientBuild(),
    react(), 
    tailwindcss(),
    inlineEntryCss(),
    VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Vibe Vault',
          short_name: 'VibeVault',
          description: 'A privacy-first, local-encrypted asset vault and multi-brokerage portfolio dashboard (with built-in daily expense ledger)',
          theme_color: '#0B0F17',
          background_color: '#0B0F17',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Task 1: Restrict precaching strictly to static build assets (exclude unused workspace media)
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: ['**/assets/aistudio/**', '**/vendor-charts-*.js', '**/*.map'],
          // Automatically evict and purge legacy/deprecated cache buckets on version upgrade
          cleanupOutdatedCaches: true,
          // Clients claim immediately on activation so security rules take effect without manual reloads
          clientsClaim: true,
          skipWaiting: true,
          // Navigate fallback strictly points to the static entry shell without retaining sensitive query params
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/assets\//,
            /^\/api\/.*/i,
            /^\/vibevault\/api\/.*/i,
            /\.[a-zA-Z0-9]+$/, // Don't fallback for static files with explicit extensions
          ],
          // Ignore URL parameters that might leak tokens or ephemeral state from navigation fallback matching
          ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^token$/, /^key$/, /^auth$/],
          // Security Hardening: Explicitly exclude dynamic, user-generated, or sensitive data routes
          runtimeCaching: [
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && /^\/assets\/vendor-charts-[\w-]+\.js$/.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'vibe-chart-chunks',
                expiration: { maxEntries: 2 },
              },
            },
            // 1. SECURITY RULE: AI Endpoints (Google Generative Language / Gemini)
            // MUST be NetworkOnly. Under NO circumstances may AI multimodal payloads, financial prompts,
            // or OCR extraction responses be cached in CacheStorage.
            {
              urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            // 2. SECURITY RULE: Backend API routes (/api/* and /vibevault/api/*)
            // Financial balance changes, parsed transactions, receipts, or keys MUST NEVER be stored in CacheStorage.
            {
              urlPattern: /^(?:https?:\/\/[^/]+)?(?:\/vibevault)?\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            // 5. SECURITY RULE: Local blobs and object URLs (blob:*)
            // Object URLs generated from encrypted backups, receipt canvas downscaling, or local files
            // must never be touched by Service Worker runtime caching.
            {
              urlPattern: /^blob:.*/i,
              handler: 'NetworkOnly',
            },
            // 6. SECURITY RULE: Backup export and download paths
            {
              urlPattern: /.*(?:backup|export|download|vault-lock).*/i,
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: false,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      target: 'esnext',
      minify: 'esbuild',
      cssCodeSplit: true,
      sourcemap: false,
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (
                id.includes('/node_modules/react/') ||
                id.includes('/node_modules/react-dom/') ||
                id.includes('/node_modules/scheduler/')
              ) {
                return 'vendor-react';
              }
              if (
                id.includes('recharts') ||
                id.includes('d3-') ||
                id.includes('victory-vendor') ||
                id.includes('decimal.js-light') ||
                id.includes('@reduxjs/toolkit') ||
                id.includes('/node_modules/redux') ||
                id.includes('/node_modules/react-redux') ||
                id.includes('/node_modules/reselect') ||
                id.includes('/node_modules/immer') ||
                id.includes('/node_modules/es-toolkit') ||
                id.includes('/node_modules/use-sync-external-store') ||
                id.includes('/node_modules/eventemitter3')
              ) {
                return 'vendor-charts';
              }
              if (
                id.includes('/node_modules/date-fns/') ||
                id.includes('/node_modules/lucide-react/')
              ) {
                return 'vendor-utils';
              }
            }
          },
        },
      },
    },
}));
