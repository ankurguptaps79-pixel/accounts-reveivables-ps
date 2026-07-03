import { defineConfig } from 'vite';

// Bundles the Firebase sync layer into one classic <script> file that the
// static pages load. The app itself (public/app.js) stays a plain script.
export default defineConfig({
  build: {
    lib: {
      entry: 'src/sync.js',
      name: 'PSARSync',
      formats: ['iife'],
      fileName: () => 'sync.iife.js',
    },
    outDir: 'public/assets',
    emptyOutDir: true,
  },
});
