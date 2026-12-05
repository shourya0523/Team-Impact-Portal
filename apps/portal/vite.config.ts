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
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSetup.ts'],
  },
});
