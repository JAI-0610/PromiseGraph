import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      // Local dev: the backend strips the /api prefix, mirroring API Gateway's root routes.
      '/api': { target: 'http://127.0.0.1:4000', changeOrigin: true },
    },
  },
  build: { sourcemap: true, chunkSizeWarningLimit: 1200 },
});
