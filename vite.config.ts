import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative paths so the build works under any GitHub Pages sub-path
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 }, // three.js WebGPU build is ~1 MB (270 KB gzip)
});
