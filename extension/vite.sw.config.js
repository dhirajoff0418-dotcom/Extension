import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./src/background/service-worker.js', import.meta.url)),
      output: {
        entryFileNames: 'service-worker.js',
        format: 'es',
        inlineDynamicImports: true,
      },
    },
  },
});
