import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/v1': process.env.WEB_API_PROXY ?? 'http://127.0.0.1:3000' },
  },
});
