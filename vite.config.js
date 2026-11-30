import fs from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In `npm run dev`, forward /api to the deployed API (via CloudFront) so local
// development uses the real DynamoDB backend.
let apiTarget;
try {
  apiTarget = JSON.parse(fs.readFileSync('./deploy.config.json', 'utf8')).url;
} catch {
  /* not deployed yet */
}

export default defineConfig({
  plugins: [react()],
  server: apiTarget ? { proxy: { '/api': { target: apiTarget, changeOrigin: true } } } : {},
});
