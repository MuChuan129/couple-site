import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const locate = part => fileURLToPath(new URL(part, import.meta.url));

const notices = ['src/vendor/liquid-glass/LICENSE', 'node_modules/react/LICENSE']
  .map(part => readFileSync(locate(part), 'utf8').trim()).join('\n\n');

await build({
  root: locate('./'),
  configFile: false,
  publicDir: false,
  envDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  esbuild: { jsx: 'automatic', legalComments: 'eof' },
  build: {
    outDir: locate('./dist-album-glass/'),
    emptyOutDir: false,
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: { output: { banner: '/*!\n' + notices + '\n*/' } },
    target: 'es2022',
    lib: {
      entry: locate('./src/album-glass-island.jsx'),
      name: 'CoupleAlbumGlass',
      fileName: () => 'album-glass.js',
      formats: ['iife'],
    },
  },
});
