import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  resolve: {
    alias: {
      '@rouzrun/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3005',
      '/health': 'http://127.0.0.1:3005',
      '/socket.io': {
        target: 'http://127.0.0.1:3005',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
