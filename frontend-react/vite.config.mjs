import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { classicPreview } from './classic-preview.mjs';

const previewRoot = fileURLToPath(new URL('./', import.meta.url));
const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws://127.0.0.1:3012 ws://glass-preview.localhost:3012",
  "frame-ancestors 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const isolatedPreview = {
  name: 'private-preview-boundary',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1:3012').pathname);
      } catch {
        response.writeHead(400).end();
        return;
      }
      if (/^\/(?:api|admin|data)(?:\/|$)/i.test(pathname)) {
        response.writeHead(404, {'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
        response.end('Isolated preview: no real application routes.');
        return;
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      next();
    });
  }
};

export default defineConfig({
  root: previewRoot,
  publicDir: false,
  envDir: false,
  envPrefix: 'PREVIEW_NO_ENV_',
  plugins: [isolatedPreview, classicPreview(fileURLToPath(new URL('../public/', import.meta.url))), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  server: {
    host: '127.0.0.1',
    port: 3012,
    strictPort: true,
    cors: false,
    allowedHosts: ['glass-preview.localhost'],
    fs: {
      strict: true,
      allow: [previewRoot],
      deny: ['.env', '.env.*', '**/.git/**', '**/data/**', '**/*.db*', '**/*.sqlite*'],
    },
    headers: {
      'Content-Security-Policy': csp,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    },
  }
});
