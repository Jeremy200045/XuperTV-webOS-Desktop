import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.VITE_BASE || './',
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    outDir: 'dist',
  },
});
