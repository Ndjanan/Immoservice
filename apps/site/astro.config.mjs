import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
// Rendu à la demande dans LE Worker du client (voir apps/api/src/worker.ts).
export default defineConfig({
  site: process.env.SITE_URL || 'http://localhost:4321',
  output: 'server',
  adapter: cloudflare({ imageService: 'passthrough' })
});
