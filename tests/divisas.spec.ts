import { addScript, CLOSE, expect, plots, sameCloses, test } from './util';

const open = (app: any, symbol: string, tf: string) => app.evaluate(async ([s, t]: string[]) => {
  const c = window.velero.ws.active;
  await c.setTimeframe(t);
  await c.setSymbol(s);
  await c.chart.ready();
}, [symbol, tf]);

/** Velas cerradas de Kraken, pedidas aparte de la app. */
async function kraken(pair: string, minutes: number): Promise<Map<number, number>> {
  const j = await (await fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${minutes}`)).json();
  const rows = Object.entries(j.result).find(([k]) => k !== 'last')![1] as [number, string, string, string, string][];
  return new Map(rows.slice(0, -1).map((k) => [k[0] * 1000, Number(k[4])]));
}

for (const [pair, tf, min] of [['EURUSD', '5', 5], ['USDCAD', '60', 60], ['GBPUSD', 'D', 1440]] as const) {
  test(`divisas: ${pair} ${tf} coincide con Kraken y llega en vivo`, async ({ app }) => {
    await open(app, `kraken:${pair}`, tf);
    sameCloses(Object.values(await plots(app, await addScript(app, CLOSE)))[0], await kraken(pair, min), 600);
    await expect(app.locator('.gl-state')).toHaveText('En vivo', { timeout: 60_000 });
  });
}

test('divisas: 2 h se arma con velas de 1 h y sigue en vivo', async ({ app }) => {
  await open(app, 'kraken:EURUSD', '120');
  const hours = await kraken('EURUSD', 60);
  const two = new Map([...hours].filter(([t]) => (t / 3_600_000) % 2 === 1 && hours.has(t - 3_600_000)).map(([t, v]) => [t - 3_600_000, v]));
  sameCloses(Object.values(await plots(app, await addScript(app, CLOSE)))[0], two, 300);
  await expect(app.locator('.gl-state')).toHaveText('En vivo', { timeout: 60_000 });
});

test('divisas: request.security("KRAKEN:EURUSD") funciona y una cripto de Kraken se avisa', async ({ app }) => {
  const id = await addScript(app, '//@version=6\nindicator("k")\nplot(request.security("KRAKEN:EURUSD", "D", close), "eur")\nplot(request.security("KRAKEN:XBTUSD", "D", close), "btc")\n');
  const p = await plots(app, id);
  const last = p.eur.at(-1)![1]!;
  expect(last).toBeGreaterThan(0.8);
  expect(last).toBeLessThan(1.6);
  expect(p.btc.every(([, v]) => v === null || Number.isNaN(v))).toBe(true);
});

test('divisas: el tipo de cambio oficial ofrece abrir el par en vivo', async ({ app }) => {
  await open(app, 'fx:CADUSD', '5');
  await app.getByRole('button', { name: 'Ver USD/CAD en vivo' }).click();
  await expect.poll(() => app.evaluate(() => window.velero.ws.active.symbol)).toBe('kraken:USDCAD');
  await expect(app.locator('.gl-livebtn')).toBeHidden();
});

test('lista Divisas: todos los pares muestran precio', async ({ app }) => {
  await app.getByLabel('Lista', { exact: true }).selectOption('Divisas');
  await expect(app.locator('.gl-wrow')).toHaveCount(9);
  await expect.poll(async () => (await app.locator('.gl-last').allInnerTexts()).filter((t) => t === '…').length, { timeout: 60_000 }).toBe(0);
});

test('favoritos: la estrella del gráfico guarda, se conserva al recargar y se quita', async ({ app }) => {
  await app.getByRole('button', { name: 'Agregar BTCUSDT a favoritos' }).click();
  await open(app, 'kraken:EURUSD', '60');
  await app.getByRole('button', { name: 'Agregar EUR/USD a favoritos' }).click();
  await app.reload();
  await app.waitForFunction(() => window.velero && !document.getElementById('splash'));
  await app.getByRole('button', { name: 'Favoritos', exact: true }).click();
  await expect(app.locator('.gl-wname')).toHaveText(['BTCUSDT', 'EUR/USD']);
  await app.getByRole('button', { name: 'Quitar EUR/USD de favoritos' }).click();
  await expect(app.locator('.gl-wname')).toHaveText(['BTCUSDT']);
});

test('más vistos: se ordenan solos por visitas', async ({ app }) => {
  await app.getByRole('button', { name: 'Más vistos' }).click();
  await expect(app.locator('.gl-wname')).toHaveText(['BTCUSDT'], { timeout: 15_000 });
  const visits = () => app.evaluate(() => Object.values(JSON.parse(localStorage.getItem('gl.lists')!).views as Record<string, number>).reduce((a, b) => a + b, 0));
  let n = await visits();
  for (const s of ['ETHUSDT', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ETHUSDT']) {
    await open(app, `binance:${s}`, '60');
    n++;
    await expect.poll(visits, { timeout: 15_000 }).toBe(n); // una visita cuenta a los 5 s
  }
  await expect(app.locator('.gl-wname')).toHaveText(['ETHUSDT', 'BTCUSDT', 'SOLUSDT']);
});
