import { devices } from '@playwright/test';
import { expect, test } from './util';

const { defaultBrowserType: _, ...pixel } = devices['Pixel 7'];
test.use(pixel);

test('teléfono: barra inferior, paneles a pantalla completa y elegir un símbolo', async ({ app }) => {
  expect(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(app.locator('#right')).toBeHidden(); // el gráfico no arranca tapado
  const nav = (name: string) => app.locator('#phonebar').getByRole('button', { name });
  await nav('Lista').click();
  await expect(app.locator('#right')).toBeVisible();
  await app.locator('.gl-wrow', { hasText: 'ETHUSDT' }).locator('.gl-wmain').click();
  await expect(app.locator('#right')).toBeHidden();
  await expect.poll(() => app.evaluate(() => window.velero.ws.active.symbol)).toBe('binance:ETHUSDT');
});

test('teléfono: pegar un script, agregarlo y volver al gráfico', async ({ app }) => {
  await app.locator('#phonebar').getByRole('button', { name: 'Pine' }).click();
  await app.locator('.monaco-editor').first().waitFor();
  await app.evaluate(() => navigator.clipboard.writeText('//@version=6\nindicator("pegado")\nplot(ta.ema(close, 20), "e")'));
  await app.getByRole('button', { name: 'Pegar', exact: true }).click();
  await expect.poll(() => app.locator('.monaco-editor').first().innerText()).toContain('pegado');
  await app.getByRole('button', { name: 'Agregar al gráfico', exact: true }).click();
  await expect(app.locator('#bottom')).toBeHidden();
  expect(await app.evaluate(() => window.velero.ws.active.chart.indicators().some((i: any) => i.id.startsWith('gl:')))).toBe(true);
});
