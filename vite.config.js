import { defineConfig } from 'vite';

/* Link previews need full addresses. Vercel provides the domain at build time; SITE_URL overrides it */
const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.SITE_URL ?? (domain ? `https://${domain}` : 'http://localhost:4173');

export default defineConfig({
  plugins: [{ name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', site) }],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800, // Three.js is one large file
    rolldownOptions: { input: ['index.html', '404.html'] },
  },
});
