// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://buddykit.dev',
  trailingSlash: 'always',
  build: { format: 'directory' },
  redirects: { '/ai/': '/#tools' },
  // The dev toolbar only appears under `npm run dev`; it is never in the built site. Off to keep previews clean.
  devToolbar: { enabled: false },
});
