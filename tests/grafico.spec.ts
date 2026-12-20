import type { Page } from '@playwright/test';
import { addScript, CLOSE, expect, plots, test } from './util';

const draws = (p: Page) => p.evaluate(() => window.velero.ws.active.chart.drawings.all());
async function area(p: Page) {
  const b = (await p.locator('#chart canvas').first().boundingBox())!;
  return (fx: number, fy: number) => [b.x + b.width * fx, b.y + b.height * fy] as const;
}

test('12 indicadores a la vez desde el buscador; RSI y MACD en panel propio', async ({ app }) => {
  await app.getByRole('button', { name: 'Indicadores', exact: true }).first().click();
  const q = app.getByLabel('Buscar indicador');
  const first = app.locator('.gl-add').first();
  for (const [text, name] of [['RSI', /RSI/], ['MACD', /MACD/], ['VWAP', /VWAP/], ['Bollinger', /Bollinger/], ['SuperTrend', /Super/i], ['ATR', /ATR/], ['OBV', /OBV/], ['EMA', /EMA/], ['HMA', /HMA/], ['KAMA', /KAMA/], ['ADX', /ADX/], ['CCI', /CCI/]] as const) {
    await q.fill(text);
    await expect(first).toContainText(name);
    await first.click();
  }
  await app.keyboard.press('Escape');
  await expect.poll(() => app.evaluate(() => window.velero.ws.active.chart.indicators().length)).toBe(13); // con el volumen inicial
  expect(await app.evaluate(() => window.velero.ws.active.chart.panes.list().length)).toBeGreaterThanOrEqual(7);
  const types = await app.evaluate(() => window.velero.ws.active.chart.indicators().map((i: any) => i.nativeType + (i.nativeType === 'moving-average' ? `:${i.inputValues().maType}` : '')));
  for (const t of ['rsi', 'macd', 'vwap', 'bollinger-bands', 'supertrend', 'average-true-range', 'on-balance-volume', 'average-directional-index', 'commodity-channel-index', 'moving-average:HMA', 'moving-average:KAMA']) expect(types).toContain(t);
});

test('categorías y favoritos del catálogo', async ({ app }) => {
  await app.getByRole('button', { name: 'Indicadores', exact: true }).first().click();
  const cats = app.getByRole('navigation', { name: 'Categorías' });
  await app.getByLabel('Buscar indicador').fill('Ichimoku');
  await app.locator('.gl-rows .gl-star').first().click();
  await app.getByLabel('Buscar indicador').fill('');
  await cats.getByRole('button', { name: 'Favoritos' }).click();
  await expect(app.locator('.gl-add')).toHaveCount(1);
  await cats.getByRole('button', { name: 'Volumen', exact: true }).click();
  expect(await app.locator('.gl-add').count()).toBeGreaterThan(15);
});

test('cambiar el período de una EMA nativa cambia sus valores, y coinciden con Pine', async ({ app }) => {
  const ema = await app.evaluate(() => window.velero.ws.active.chart.addNativeIndicator('ema', { inputs: { length: 20 } }).id);
  // El valor que muestra la ventana de datos de Vela para la última vela, en su formato español.
  const read = () => app.evaluate(() => {
    const g = window.velero.ws.active.chart.renderer.dataWindowReadout()?.groups.find((x: any) => /EMA|xponencial/.test(x.name) || x.rows.some((y: any) => /EMA/.test(y.label)));
    return Number((g?.rows[0].value ?? 'NaN').replace(/\./g, '').replace(',', '.'));
  });
  const id = await addScript(app, '//@version=6\nindicator("ref")\nplot(ta.ema(close,20),"a")\nplot(ta.ema(close,50),"b")');
  const ref = async (k: string) => (await plots(app, id))[k].at(-1)![1]!;
  const [a, b] = [await ref('a'), await ref('b')];
  expect(Math.abs(a / b - 1), 'las dos medias deben distinguirse').toBeGreaterThan(1e-3);
  // La última vela se mueve mientras se lee: se admite una diez milésima.
  const same = async (k: string) => expect(Math.abs((await read()) / (await ref(k)) - 1)).toBeLessThan(1e-4);
  await expect(() => same('a')).toPass({ timeout: 15_000 });
  await app.evaluate((i) => { window.velero.ws.active.chart.indicators().find((x: any) => x.id === i).setInputs({ length: 50 }); }, ema);
  await expect(() => same('b')).toPass({ timeout: 15_000 });
});

test('línea de tendencia y Fibonacci: dibujar, mover, bloquear, duplicar, eliminar y deshacer', async ({ app }) => {
  const at = await area(app);
  for (const [tool, y] of [['trendline', 0.3], ['fibretracement', 0.5]] as const) {
    const n = (await draws(app)).length;
    await app.evaluate((t) => window.velero.ws.active.chart.drawings.setTool(t), tool);
    await app.mouse.click(...at(0.3, y));
    await app.mouse.move(...at(0.45, y + 0.1), { steps: 5 });
    await app.mouse.click(...at(0.5, y + 0.15));
    await expect.poll(async () => (await draws(app)).length).toBe(n + 1);
    const d = (await draws(app)).at(-1);
    expect(d.type).toBe(tool);
    expect(d.anchors).toHaveLength(2);
  }
  const line = async () => (await draws(app)).find((d: any) => d.type === 'trendline');
  const before = await line();
  const drag = async () => {
    await app.mouse.move(...at(0.4, 0.375));
    await app.mouse.down();
    await app.mouse.move(...at(0.45, 0.3), { steps: 8 });
    await app.mouse.up();
  };
  await drag();
  expect((await line()).anchors[0].price).not.toBe(before.anchors[0].price);
  await app.keyboard.press('Control+z');
  await expect.poll(async () => (await line()).anchors[0].price).toBe(before.anchors[0].price);

  await app.evaluate((i) => window.velero.ws.active.chart.drawings.lock(i), before.id);
  await drag();
  expect((await line()).anchors).toEqual(before.anchors);
  await app.evaluate((i) => window.velero.ws.active.chart.drawings.lock(i, false), before.id);

  await app.evaluate((i) => window.velero.ws.active.chart.drawings.duplicate([i]), before.id);
  await expect.poll(async () => (await draws(app)).length).toBe(3);
  await app.evaluate(() => { const d = window.velero.ws.active.chart.drawings; d.remove(d.all().at(-1).id); });
  expect(await draws(app)).toHaveLength(2);
  await app.evaluate(() => { window.velero.ws.active.chart.drawings.undo(); });
  expect(await draws(app)).toHaveLength(3);
  await app.evaluate(() => { window.velero.ws.active.chart.drawings.clear(); });
  expect(await draws(app)).toHaveLength(0);
});

test('multi-gráfico: cuatro celdas con símbolo propio, atribución en cada una y sincronización', async ({ app }) => {
  await app.evaluate(() => { window.velero.ws.setLayout('4'); });
  await expect.poll(() => app.evaluate(() => window.velero.ws.cells().length)).toBe(4);
  await app.evaluate(() => { const c = window.velero.ws.cells(); c[1].setSymbol('binance:ETHUSDT'); c[2].setSymbol('binance:BTCUSDT.P'); c[3].setTimeframe('60'); });
  await expect.poll(() => app.evaluate(() => window.velero.ws.cells().map((c: any) => `${c.symbol} ${c.timeframe}`))).toEqual(['binance:BTCUSDT 240', 'binance:ETHUSDT 240', 'binance:BTCUSDT.P 240', 'binance:BTCUSDT 60']);
  await expect(app.locator('.gl-state[data-state="live"]')).toHaveCount(4);
  await expect(app.locator('.gl-mark')).toHaveCount(4);
  await expect.poll(() => app.locator('.vela-attribution').evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().width > 0).length)).toBe(4);
  await app.evaluate(() => { window.velero.ws.sync.set('symbol', true); window.velero.ws.active.setSymbol('binance:SOLUSDT'); });
  await expect.poll(() => app.evaluate(() => window.velero.ws.cells().every((c: any) => c.symbol === 'binance:SOLUSDT'))).toBe(true);
});

test('temas oscuro y claro, y se recuerdan', async ({ app }) => {
  const bg = () => app.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await bg();
  await app.getByRole('button', { name: 'Tema oscuro o claro' }).click();
  expect(await bg()).not.toBe(dark);
  await app.reload();
  await expect(app.locator('html')).toHaveAttribute('data-theme', 'light');
  // El propio gráfico también es claro.
  const px = await app.locator('#chart').evaluate((e) => getComputedStyle(e.querySelector('.vela-widget-topbar')!).color);
  const [r] = px.match(/\d+/g)!.map(Number);
  expect(r).toBeLessThan(120);
});

test('captura PNG: incluye la marca de agua con el logo', async ({ app }) => {
  await app.waitForTimeout(1500);
  const shot = () => app.evaluate(async () => window.velero.ws.screenshot() as string);
  const withMark = await shot();
  expect(withMark).toMatch(/^data:image\/png/);
  await app.evaluate(() => { for (const e of document.querySelectorAll<SVGElement>('.gl-mark')) e.style.visibility = 'hidden'; });
  const diff = await app.evaluate(async ([a, b]) => {
    const px = async (u: string) => { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(i.width, i.height); const x = c.getContext('2d')!; x.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: x.getImageData(0, 0, i.width, i.height).data }; };
    const [p, q] = [await px(a), await px(b)];
    // Solo el centro del gráfico, donde va el logo.
    let n = 0;
    for (let y = Math.floor(p.h * 0.25); y < p.h * 0.6; y++) for (let x = Math.floor(p.w * 0.42); x < p.w * 0.58; x++) { const i = (y * p.w + x) * 4; if (Math.abs(p.d[i] - q.d[i]) > 3) n++; }
    return n;
  }, [withMark, await shot()]);
  expect(diff).toBeGreaterThan(500);
});

test('valores enormes: compactos en el eje y completos en la leyenda', async ({ app }) => {
  test.skip(!!process.env.VELERO_URL, 'importa módulos del código fuente, que la versión compilada no tiene');
  await addScript(app, '//@version=6\nindicator("Enorme")\nplot(123456789012345, "v")');
  await expect(app.getByText('123.456.789.012.345').first()).toBeVisible();
  expect(await app.evaluate(async () => (await import('/src/core/format.ts' as string)).compactBig(123.5e12))).toBe('123,5 B');
});

test('Bar Replay: sin velas futuras, avanza de a una y reproduce', async ({ app }) => {
  const id = await addScript(app, CLOSE);
  const all = (await plots(app, id)).c;
  const from = all.at(-200)![0];
  const H4 = 14_400_000;
  await app.getByRole('button', { name: 'Bar Replay' }).first().click();
  const local = await app.evaluate((t) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16), from);
  await app.getByLabel('Inicio de la repetición').fill(local);
  await app.getByRole('button', { name: 'Ir a la fecha' }).click();
  const cursor = () => app.evaluate(() => window.velero.ws.replay.state.cursorTime);
  const last = async () => (await plots(app, id)).c.at(-1)?.[0];
  await expect.poll(() => app.evaluate(() => window.velero.ws.replay.state.active)).toBe(true);
  const c0 = await cursor();
  expect(Math.abs(c0 - from)).toBeLessThanOrEqual(H4);
  await expect.poll(last).toBe(c0);
  await app.getByRole('button', { name: 'Avanzar una vela' }).click();
  await expect.poll(cursor).toBe(c0 + H4);
  await expect.poll(last).toBe(c0 + H4);
  await app.getByLabel('Velocidad').selectOption('200');
  await app.getByRole('button', { name: 'Reproducir o pausar' }).click();
  await expect.poll(cursor).toBeGreaterThan(c0 + 5 * H4);
  await app.getByRole('button', { name: 'Reproducir o pausar' }).click();
  const c1 = await cursor();
  await expect.poll(last).toBe(c1);
  expect(c1).toBeLessThan(all.at(-1)![0]);
  await app.getByRole('button', { name: 'Salir de la repetición' }).click();
  await expect.poll(last).toBeGreaterThanOrEqual(all.at(-1)![0]);
});

test('comparar símbolos y cambiar a Heikin Ashi', async ({ app }) => {
  await app.evaluate(() => { window.velero.ws.active.addNative('compare', { inputs: { symbol: 'binance:ETHUSDT' } }); });
  await expect.poll(() => app.evaluate(() => window.velero.ws.active.compareItems().length)).toBe(1);
  await app.locator('.vela-widget-topbar button[aria-label*="elas"], .vela-widget-topbar button[title*="elas"], .vela-widget-style').first().click();
  await app.getByText('Heikin Ashi').first().click();
  await expect.poll(() => app.evaluate(() => JSON.stringify(window.velero.ws.getState()).toLowerCase())).toContain('heikin');
});
