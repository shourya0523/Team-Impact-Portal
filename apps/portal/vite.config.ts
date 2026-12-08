import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // Lets the portal call the API as /api/* in development without CORS setup.
    proxy: {
      '/api': {
        // Follows the API's PORT so `PORT=3001 pnpm dev:mock` works.
        target: `http://localhost:${process.env.PORT ?? 3000}`,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // The mock API's file links point at the origin it was reached through (this server), so a
      // post photo's `/media/:id` must reach it too. The real API's links go to the bucket.
      '/media': { target: `http://localhost:${process.env.PORT ?? 3000}` },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSetup.ts'],
  },
});
