import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

const require = createRequire(import.meta.url);
const pyodideDir = dirname(require.resolve('pyodide/package.json'));

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({ targets: [{ src: `${pyodideDir}/*`, dest: 'pyodide' }] }),
  ],
  worker: { format: 'es' },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:5000' },
  },
});
