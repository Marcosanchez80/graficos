import { defineConfig } from '@playwright/test';

/** VELERO_URL: probar una versión ya publicada, con la barra final: https://usuario.github.io/graficos/ */
const published = process.env.VELERO_URL;

export default defineConfig({
  testDir: 'tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  workers: 2, // las pruebas usan los servidores reales: pocas a la vez para no chocar con sus límites
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/resultados.json' }]],
  use: { baseURL: published ?? 'http://localhost:5173', channel: 'chrome', viewport: { width: 1500, height: 900 }, locale: 'es-ES', permissions: ['clipboard-read', 'clipboard-write', 'notifications'], screenshot: 'only-on-failure' },
  webServer: published ? undefined : { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 60_000 },
});
