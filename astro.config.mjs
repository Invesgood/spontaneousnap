// @ts-check
import { defineConfig, envField } from 'astro/config';

import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';

// SITE_URL dibaca saat build, contoh: https://snaps.domainmu.com
const { SITE_URL } = loadEnv(process.env.NODE_ENV ?? 'production', process.cwd(), '');
const site = SITE_URL ? new URL(SITE_URL) : undefined;

const secret = (opts = {}) => envField.string({ context: 'server', access: 'secret', ...opts });

// https://astro.build/config
export default defineConfig({
  output: 'server',
  // Matikan toolbar Astro yang mengambang di mode dev (tidak pernah muncul di versi online)
  devToolbar: { enabled: false },
  site: site?.origin,
  server: {
    // Izinkan akses server dev lewat tunnel ngrok (semua subdomain ngrok)
    allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app', '.ngrok.app'],
  },
  security: {
    // Domain yang dipercaya untuk header Host (dibutuhkan untuk proteksi CSRF di balik Caddy).
    allowedDomains: site ? [{ hostname: site.hostname, protocol: site.protocol.replace(':', '') }] : [],
  },
  adapter: node({
    mode: 'standalone',
    bodySizeLimit: 100 * 1024 * 1024, // 100 MB per request
  }),

  env: {
    schema: {
      ADMIN_PASSWORD: secret(),
      SESSION_SECRET: secret(),
      DATA_DIR: secret({ default: './data' }),
      MAX_UPLOAD_MB: envField.number({ context: 'server', access: 'secret', default: 80 }),

      // Isi semua variabel R2 untuk menyimpan foto di Cloudflare R2.
      // Kalau dikosongkan, foto disimpan di disk server (DATA_DIR/media).
      R2_ACCOUNT_ID: secret({ optional: true }),
      R2_ACCESS_KEY_ID: secret({ optional: true }),
      R2_SECRET_ACCESS_KEY: secret({ optional: true }),
      R2_BUCKET: secret({ optional: true }),
      R2_PUBLIC_URL: secret({ optional: true }),
    },
  },

  vite: {
    plugins: [tailwindcss()],
  },
});
