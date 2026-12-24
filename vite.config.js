import { defineConfig } from 'vite';

/* The site's address. Link previews and search engines need it in full */
const SITE_URL = 'https://adarshsingh-portfolio.vercel.app';

export default defineConfig({
  plugins: [{ name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL) }],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800, // Three.js is one large file
    rolldownOptions: { input: ['index.html', '404.html'] },
  },
});
