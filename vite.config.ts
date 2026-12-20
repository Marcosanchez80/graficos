import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { macroPlugin } from './plugins/macro/index';

const version = (pkg: string): string => JSON.parse(readFileSync(new URL(`./node_modules/${pkg}/package.json`, import.meta.url), 'utf8')).version;

export default defineConfig(({ mode }) => ({
  // `--mode web`: sitio estático, en cualquier carpeta de cualquier dominio.
  base: mode === 'web' ? './' : '/',
  plugins: [macroPlugin(mode === 'web')],
  // Las versiones salen de los paquetes instalados, no se escriben a mano.
  define: {
    __PINETS_VERSION__: JSON.stringify(version('pinets')),
    __VELA_VERSION__: JSON.stringify(version('@luxalgo/vela')),
    __VELA_PINETS_VERSION__: JSON.stringify(version('@luxalgo/vela-pinets')),
  },
  // Siempre el mismo origen: el almacenamiento del navegador depende de él.
  server: { host: 'localhost', port: 5173, strictPort: true, watch: { ignored: ['**/tests/**', '**/docs/**', '**/test-results/**'] } },
  preview: { host: 'localhost', port: 5173, strictPort: true },
  build: { outDir: mode === 'web' ? 'dist-web' : 'dist', target: 'es2023', chunkSizeWarningLimit: 8000 },
  worker: { format: 'es' },
}));
