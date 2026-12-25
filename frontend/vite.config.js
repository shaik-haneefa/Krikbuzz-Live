import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && !res.headersSent && typeof res.writeHead === 'function') {
              res.writeHead(502, { 'Content-Type': 'application/json' });
              res.end(
                JSON.stringify({
                  error: 'Backend API is unreachable at http://127.0.0.1:4000. Please ensure the backend server is running.',
                  code: 'BACKEND_UNAVAILABLE'
                })
              );
            }
          });
        }
      },
      '/ws': {
        target: 'ws://127.0.0.1:4000',
        ws: true
      }
    }
  }
});
