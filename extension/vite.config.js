import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./options.html', import.meta.url)),
      output: {
        entryFileNames: 'options-[name].js',
        chunkFileNames: 'options-[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
