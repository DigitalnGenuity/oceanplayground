import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';

export default defineConfig({
  site: 'https://oceanplayground.ca',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never' },
  devToolbar: { enabled: false },
  integrations: [preact()],
  // Astro hashes its own inline scripts. Nothing on the site loads from another company.
  security: { csp: { directives: ["default-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self' blob:", "font-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"] } },
  vite: { worker: { format: 'es' }, build: { chunkSizeWarningLimit: 1100 } },
});
