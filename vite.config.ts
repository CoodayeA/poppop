import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  cacheDir: process.env.VITE_CACHE_DIR || undefined,
  plugins: [react()],
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      // Object form keeps the browser's Host header; the string shorthand sets
      // changeOrigin, which makes the server's same-origin check reject writes.
      '/api': { target: 'http://localhost:3000' },
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
});
