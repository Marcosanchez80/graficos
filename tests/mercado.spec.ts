import { addScript, CLOSE, expect, klines, plots, ready, REST, sameCloses, test } from './util';

const H4 = 14_400_000;

test('abre en BTC/USDT 4h, en español, con cierres iguales a Binance', async ({ app }) => {
  expect(await app.evaluate(() => [window.velero.ws.active.symbol, window.velero.ws.active.timeframe, window.velero.ws.cells().length])).toEqual(['binance:BTCUSDT', '240', 1]);
  await expect(app.getByRole('button', { name: 'Fábrica de Traders - Gráficos', exact: true })).toBeVisible();
  await expect(app.getByRole('button', { name: 'Indicadores', exact: true }).first()).toBeVisible();
  const id = await addScript(app, CLOSE);
  sameCloses((await plots(app, id)).c, await klines('BTCUSDT', '4h'), 290);
});

for (const s of ['ETHUSDT', 'SOLUSDT', 'BTCUSDT.P']) {
  test(`${s}: cierres iguales a Binance y velas en vivo`, async ({ app }) => {
    const id = await addScript(app, CLOSE);
    if (s.endsWith('.P')) await app.evaluate((x) => window.velero.ws.active.setSymbol(`binance:${x}`), s);
    else await app.locator(`[data-symbol="binance:${s}"] .gl-wmain`).click();
    const ref = await klines(s, '4h');
    await expect(async () => sameCloses((await plots(app, id)).c, ref, 290)).toPass({ timeout: 40_000 });
    await expect(app.locator('.gl-state')).toHaveText('En vivo');
    // La vela abierta cambia con los datos que llegan por WebSocket.
    const ticks = await app.evaluate(() => new Promise<number>((ok) => {
      let n = 0;
      window.velero.ws.active.chart.on('bar', () => { if (++n === 3) ok(n); });
      setTimeout(() => ok(n), 40_000);
    }));
    expect(ticks).toBe(3);
  });
}

test('15 temporalidades iguales a Binance, incluida 3D', async ({ app }) => {
  test.setTimeout(240_000);
  const id = await addScript(app, CLOSE);
  expect(Object.keys(REST)).toHaveLength(15);
  for (const [tf, rest] of Object.entries(REST)) {
    await test.step(rest, async () => {
      await app.evaluate((t) => window.velero.ws.active.setTimeframe(t), tf);
      const ref = await klines('BTCUSDT', rest, 100);
      await expect(async () => {
        const c = (await plots(app, id)).c;
        sameCloses(c, ref, 90);
        // Que sean de esta temporalidad, no las anteriores: aperturas idénticas, una a una.
        const last = Math.max(...ref.keys());
        expect(c.map(([t]) => t).filter((t) => t <= last).slice(-90)).toEqual([...ref.keys()].slice(-90));
      }).toPass({ timeout: 40_000 });
    });
  }
});

test('el menú ofrece las 15 temporalidades', async ({ app }) => {
  await app.getByRole('button', { name: /^Temporalidad/ }).first().click();
  for (const t of ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1D', '3D', '1S', '1M']) await expect(app.getByText(t, { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test('historial progresivo: carga velas más antiguas al llegar al borde', async ({ app }) => {
  const id = await addScript(app, CLOSE);
  const before = (await plots(app, id)).c;
  await app.evaluate(([t, h]) => window.velero.ws.active.chart.setVisibleRange({ from: t, to: t + 100 * h }), [before[0][0], H4]);
  await expect(async () => expect((await plots(app, id)).c.length).toBeGreaterThan(before.length + 1000)).toPass({ timeout: 60_000 });
  const t = (await plots(app, id)).c.map((x) => x[0]);
  expect(new Set(t).size).toBe(t.length);
  expect(t.slice(1).every((x, i) => x > t[i])).toBe(true);
  // La vista no salta: sigue cerca de donde estaba.
  const v = await app.evaluate(() => window.velero.ws.active.chart.getVisibleRange());
  expect(Math.abs(v.from - before[0][0])).toBeLessThan(200 * H4);
});

test('historial: llega a 20 000 velas y ahí se detiene', async ({ app }) => {
  test.setTimeout(240_000);
  await app.evaluate(() => window.velero.ws.active.setTimeframe('15'));
  const id = await addScript(app, CLOSE);
  let n = 0;
  for (let i = 0; i < 12; i++) {
    const c = (await plots(app, id)).c;
    n = c.length;
    if (n >= 20_000) break;
    await app.evaluate((t) => window.velero.ws.active.chart.setVisibleRange({ from: t, to: t + 100 * 900_000 }), c[0][0]);
    await expect(async () => expect((await plots(app, id)).c.length).toBeGreaterThan(n)).toPass({ timeout: 60_000 });
  }
  expect(n).toBeGreaterThanOrEqual(20_000);
  expect(n).toBeLessThan(20_100);
});

async function reference(symbol: string): Promise<Map<number, number>> {
  if (symbol.startsWith('coinbase')) {
    const r = (await (await fetch('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600', { headers: { 'User-Agent': 'Mozilla/5.0' } })).json()) as number[][];
    const rows = r.map((k) => [k[0] * 1000, k[4]]).sort((a, b) => a[0] - b[0]);
    return new Map(rows.filter(([t]) => (t + 3_600_000) % H4 === 0).map(([t, c]) => [t + 3_600_000 - H4, c] as [number, number]).filter(([t]) => t + H4 < Date.now()));
  }
  const coin = symbol.slice('hyperliquid:'.length);
  const body = JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: '4h', startTime: Date.now() - 100 * H4, endTime: Date.now() } });
  const r = (await (await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).json()) as { t: number; T: number; c: string }[];
  return new Map(r.filter((k) => k.T < Date.now() - 2000).map((k) => [k.t, Number(k.c)]));
}
for (const [symbol, name] of [['coinbase:BTC-USD', 'Coinbase'], ['hyperliquid:BTC', 'Hyperliquid'], ['hyperliquid:xyz:GOLD', 'HIP-3 oro'], ['hyperliquid:xyz:SILVER', 'HIP-3 plata'], ['hyperliquid:xyz:CL', 'HIP-3 petróleo'], ['hyperliquid:xyz:SP500', 'HIP-3 índice'], ['hyperliquid:xyz:EUR', 'HIP-3 EUR/USD'], ['hyperliquid:xyz:NVDA', 'HIP-3 acción']]) {
  test(`${name}: cierres iguales a su API`, async ({ app }) => {
    const id = await addScript(app, CLOSE);
    await app.evaluate((s) => window.velero.ws.active.setSymbol(s), symbol);
    const ref = await reference(symbol);
    await expect(async () => sameCloses((await plots(app, id)).c, ref, 50)).toPass({ timeout: 50_000 });
    if (!symbol.includes('xyz')) await expect(app.locator('.gl-state')).toHaveText('En vivo', { timeout: 60_000 });
  });
}

test('lista: 20 pares con precio real, agregar, ordenar, favorito, quitar y listas propias', async ({ app }) => {
  const rows = app.locator('.gl-wrow');
  await expect(rows).toHaveCount(20);
  await expect(app.locator('.gl-last', { hasText: '…' })).toHaveCount(0);
  const real = Number(((await (await fetch('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT')).json()) as { price: string }).price);
  const mine = await app.evaluate(() => window.velero.quotes.get('binance:BTCUSDT').last);
  expect(Math.abs(mine / real - 1)).toBeLessThan(0.003);

  await app.getByLabel('Agregar símbolo a la lista').fill('ETHUSDT.P');
  await app.locator('.gl-hits button', { hasText: 'PERP' }).first().click();
  const perp = app.locator('[data-symbol="binance:ETHUSDT.P"]');
  await expect(perp.locator('.gl-kind')).toHaveText('PERP');
  await expect(perp.locator('.gl-last')).toHaveText(/\d/);
  await app.getByLabel('Ordenar').selectOption('name');
  await expect(rows.first()).toHaveAttribute('data-symbol', 'binance:AAVEUSDT');
  await perp.getByRole('button', { name: /Favorito/ }).click();
  await expect(rows.first()).toHaveAttribute('data-symbol', 'binance:ETHUSDT.P');
  await rows.first().hover();
  await rows.first().getByRole('button', { name: /Quitar/ }).click();
  await expect(perp).toHaveCount(0);
  await app.getByRole('button', { name: 'Lista nueva' }).click();
  await app.getByLabel('Nombre').fill('Mía');
  await app.getByRole('button', { name: 'Crear', exact: true }).click();
  await expect(app.getByText('La lista está vacía')).toBeVisible();
});

const BINANCE_WS = /stream\.binance|data-stream\.binance/;
test('reconexión: sin conexión, reintento y en vivo de nuevo', async ({ page }) => {
  let blocked = false;
  const open = new Set<{ close: () => Promise<void> }>();
  await page.routeWebSocket(BINANCE_WS, (w) => {
    if (blocked) { void w.close(); return; }
    w.connectToServer();
    open.add(w);
  });
  await page.goto('./');
  await ready(page);
  const pill = page.locator('.gl-state');
  await expect(pill).toHaveText('En vivo');
  blocked = true;
  await Promise.all([...open].map((w) => w.close()));
  await expect(pill).toHaveText('Sin conexión', { timeout: 20_000 });
  blocked = false;
  await expect(pill).toHaveText('En vivo', { timeout: 70_000 });
});

test('estado Retrasado a los 90 s sin velas por WebSocket ni por REST', async ({ page }) => {
  let mute = false;
  await page.route(/klines/, (r) => (mute ? r.abort() : r.continue()));
  await page.routeWebSocket(BINANCE_WS, (w) => {
    const server = w.connectToServer();
    server.onMessage((m) => { if (!mute) w.send(m); });
  });
  await page.goto('./');
  await ready(page);
  const pill = page.locator('.gl-state');
  await expect(pill).toHaveText('En vivo');
  mute = true;
  const t0 = Date.now();
  await expect(pill).toHaveText('Retrasado', { timeout: 110_000 });
  expect(Date.now() - t0).toBeGreaterThan(80_000);
});

test('perpetuos: usa la ruta de WebSocket que sí envía datos', async ({ page }) => {
  const urls: string[] = [];
  page.on('websocket', (w) => urls.push(w.url()));
  await page.goto('./');
  await ready(page);
  await page.evaluate(() => window.velero.ws.active.setSymbol('binance:BTCUSDT.P'));
  await expect.poll(() => urls.filter((u) => u.includes('fstream')).length).toBeGreaterThan(0);
  await expect(page.locator('.gl-state')).toHaveText('En vivo');
  expect(urls.filter((u) => u.includes('fstream') && !u.includes('/market/'))).toEqual([]);
});
