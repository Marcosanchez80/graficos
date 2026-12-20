import { readFileSync } from 'node:fs';
import { addScript, CLOSE, consoleOf, expect, klines, lastId, openEditor, plots, runInEditor, runOk, test } from './util';

test('escribir un indicador v6 desde cero, agregarlo, cambiar un input y actualizar', async ({ app }) => {
  await openEditor(app);
  await app.evaluate(() => window.velero.editor.set('', 'pine'));
  await app.locator('.gl-monaco .monaco-editor').first().click();
  for (const l of ['//@version=6', 'indicator("Escrito a mano", overlay=true)', 'n = input.int(5, "Largo")', 'plot(ta.sma(close, n), "m")']) {
    await app.keyboard.type(l);
    await app.keyboard.press('Escape'); // cierra las sugerencias
    await app.keyboard.press('End');
    await app.keyboard.press('Enter');
  }
  await app.keyboard.press('Control+Enter');
  await runOk(app);
  const id = await lastId(app);
  const read = async () => (await plots(app, id)).m.at(-2)![1]!;
  const closes = (await plots(app, await addScript(app, CLOSE))).c.map((x) => x[1]!);
  const sma = (n: number) => closes.slice(-1 - n, -1).reduce((a, b) => a + b, 0) / n;
  expect(await read()).toBeCloseTo(sma(5), 6);
  // El input se edita desde la configuración del indicador.
  await app.evaluate((i) => { window.velero.ws.active.chart.renderer.openIndicatorSettings(i); }, id);
  const field = app.locator('input[type=number], input[inputmode]').filter({ visible: true }).first();
  await field.fill('11');
  await field.press('Enter');
  await expect.poll(read).toBeCloseTo(sma(11), 6);
  await app.keyboard.press('Escape');
  await app.evaluate(() => { window.velero.editor.insert('//@version=6\nindicator("Escrito a mano", overlay=true)\nplot(close * 2, "m")\n'); });
  await app.getByRole('button', { name: 'Actualizar indicador' }).click();
  await expect.poll(read).toBeCloseTo(closes.at(-2)! * 2, 6);
  expect(await app.evaluate((i) => window.velero.ws.active.chart.indicators().filter((x: any) => x.id === i).length, id)).toBe(1);
  await app.getByRole('button', { name: 'Eliminar del gráfico' }).click();
  expect(await app.evaluate((i) => window.velero.ws.active.chart.indicators().some((x: any) => x.id === i), id)).toBe(false);
});

const V5 = `//@version=5
indicator(title="Estilo v5", shorttitle="v5", overlay=false)
len = input.int(14, minval=1, title="Length")
src = input(close, "Source")
up = ta.rma(math.max(ta.change(src), 0), len)
down = ta.rma(-math.min(ta.change(src), 0), len)
rsi = down == 0 ? 100 : up == 0 ? 0 : 100 - (100 / (1 + up / down))
plot(rsi, "RSI", color=#7E57C2)
plot(ta.rsi(src, len), "nativo", display=display.none)
hline(70, "Upper", color=#787B86)
`;
const V6 = `//@version=6
indicator("Estilo v6", overlay = true, max_lines_count = 50, max_labels_count = 50, max_boxes_count = 50)
type Nivel
    float precio
    int   vela
enum Modo
    rapido = "Rápido"
    lento = "Lento"
modo = input.enum(Modo.rapido, "Modo")
n = switch modo
    Modo.rapido => 5
    => 15
var array<float> piv = array.new<float>()
var niveles = array.new<Nivel>()
ph = ta.pivothigh(high, n, n)
if not na(ph)
    array.push(piv, ph)
    niveles.push(Nivel.new(ph, bar_index - n))
    line.new(bar_index - n, ph, bar_index, ph, color = color.red)
    label.new(bar_index - n, ph, str.tostring(ph, format.mintick), style = label.style_label_down, color = color.red, textcolor = color.white)
    box.new(bar_index - n, ph, bar_index, ph * 0.995, bgcolor = color.new(color.red, 80))
    if piv.size() > 20
        piv.shift()
float suma = 0
for p in piv
    suma += p
plot(piv.size() > 0 ? suma / piv.size() : na, "media de pivotes")
plot(niveles.size(), "cuantos", display = display.none)
plot(line.all.size(), "lineas", display = display.none)
plot(label.all.size(), "etiquetas", display = display.none)
plot(box.all.size(), "cajas", display = display.none)
`;

test('pegar un v5 (overlay=false, panel propio)', async ({ app }) => {
  const panes = () => app.evaluate(() => window.velero.ws.active.chart.panes.list().length);
  const before = await panes();
  await runInEditor(app, V5);
  await runOk(app);
  expect(await panes()).toBe(before + 1);
  const p = await plots(app, await lastId(app));
  const pairs = p.RSI.map((x, i) => [x[1], p.nativo[i][1]]).slice(200);
  expect(pairs.length).toBeGreaterThan(1000);
  for (const [a, b] of pairs) expect(Math.abs(a! - b!)).toBeLessThan(1e-6);
});

test('pegar un v6 (overlay=true) con label, line, box, arrays, switch, tipos y enum', async ({ app }) => {
  const panes = () => app.evaluate(() => window.velero.ws.active.chart.panes.list().length);
  const before = await panes();
  const clean = await app.locator('#chart').screenshot();
  await runInEditor(app, V6);
  await runOk(app);
  expect(await panes()).toBe(before);
  const p = await plots(app, await lastId(app));
  expect(p.cuantos.at(-1)![1]).toBeGreaterThan(20);
  for (const k of ['lineas', 'etiquetas', 'cajas']) expect(p[k].at(-1)![1], k).toBeGreaterThan(20);
  expect(clean.equals(await app.locator('#chart').screenshot())).toBe(false);
});

test('SMA, EMA y RSI contra una implementación independiente', async ({ app }) => {
  const id = await addScript(app, '//@version=6\nindicator("x")\nplot(close,"c")\nplot(ta.sma(close,20),"sma")\nplot(ta.ema(close,20),"ema")\nplot(ta.rsi(close,14),"rsi")');
  const p = await plots(app, id);
  const c = p.c.map((x) => x[1]!);
  const n = c.length;
  const sma = (i: number, k: number) => c.slice(i - k + 1, i + 1).reduce((a, b) => a + b, 0) / k;
  const ema: number[] = [];
  for (let i = 19; i < n; i++) ema[i] = i === 19 ? sma(19, 20) : ema[i - 1] + (2 / 21) * (c[i] - ema[i - 1]);
  const rsi: number[] = [];
  let g = 0, l = 0;
  for (let i = 1; i < n; i++) {
    const d = c[i] - c[i - 1];
    if (i <= 14) { g += Math.max(d, 0) / 14; l += Math.max(-d, 0) / 14; } else { g = (g * 13 + Math.max(d, 0)) / 14; l = (l * 13 + Math.max(-d, 0)) / 14; }
    if (i >= 14) rsi[i] = 100 - 100 / (1 + g / l);
  }
  let worst = 0;
  for (let i = 19; i < n - 1; i++) worst = Math.max(worst, Math.abs(p.sma[i][1]! / sma(i, 20) - 1), Math.abs(p.ema[i][1]! / ema[i] - 1), Math.abs(p.rsi[i][1]! - rsi[i]));
  console.log(`Peor diferencia en ${n - 20} velas: ${worst}`);
  expect(n).toBeGreaterThan(1400);
  expect(worst).toBeLessThan(1e-6);
});

test('request.security diario igual a los cierres diarios de Binance', async ({ app }) => {
  const id = await addScript(app, '//@version=6\nindicator("mtf")\nplot(request.security(syminfo.tickerid,"D",close[1],lookahead=barmerge.lookahead_on),"d")\nplot(request.security("BINANCE:ETHUSDT","D",close[1],lookahead=barmerge.lookahead_on),"eth")');
  const p = await plots(app, id);
  const day = 86_400_000;
  for (const [k, s] of [['d', 'BTCUSDT'], ['eth', 'ETHUSDT']] as const) {
    const ref = await klines(s, '1d', 200);
    const pairs = p[k].map(([t, v]) => [v, ref.get(Math.floor(t / day) * day - day)]).filter((x) => x[1] !== undefined);
    expect(pairs.length).toBeGreaterThan(1000);
    expect(pairs.filter(([a, b]) => a === null || Math.abs(a! - b!) > 1e-6), k).toEqual([]);
  }
});

test('cambiar de símbolo recalcula el script', async ({ app }) => {
  const id = await addScript(app, CLOSE);
  await app.evaluate(() => window.velero.ws.active.setSymbol('binance:LTCUSDT'));
  const ref = await klines('LTCUSDT', '4h', 50);
  await expect(async () => { const m = new Map((await plots(app, id)).c); for (const [t, v] of ref) expect(m.get(t)).toBe(v); }).toPass({ timeout: 40_000 });
});

test('error de sintaxis: mensaje real, línea y subrayado', async ({ app }) => {
  await runInEditor(app, '//@version=6\nindicator("malo")\nx = ta.sma(close, 14\nplot(x)\n');
  const row = app.locator('.gl-log.error');
  await expect(row).toContainText('Failed to transpile');
  const marks = await app.evaluate(() => window.velero.editor.markers());
  expect(marks).toHaveLength(1);
  expect(await row.innerText()).toContain(`Ir a la línea ${marks[0].line}`);
  console.log('Marcador:', JSON.stringify(marks[0]));
  await expect(app.locator('.gl-monaco .squiggly-error')).toHaveCount(1);
  // El script roto no queda en el gráfico.
  expect(await app.evaluate(() => window.velero.ws.active.chart.indicators().filter((i: any) => i.id.startsWith('gl:')).length)).toBe(0);
});

test('función inexistente: error real y «Adaptar con IA» con todo lo necesario', async ({ app }) => {
  const code = '//@version=6\nindicator("falta")\nx = ta.noexiste(close, 14)\nplot(x)\n';
  await runInEditor(app, code);
  await expect(app.locator('.gl-log.error')).toContainText('ta.noexiste is not a function');
  expect((await app.evaluate(() => window.velero.editor.markers()))[0]).toMatchObject({ line: 3, col: 5 });
  await app.getByRole('button', { name: 'Adaptar con IA' }).click();
  await expect(app.getByText('Copiado al portapapeles').first()).toBeVisible();
  const text = (await app.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '');
  const version = /"version":\s*"([^"]+)"/.exec(readFileSync('node_modules/pinets/package.json', 'utf8'))![1];
  for (const s of [code.trim(), 'ta.noexiste is not a function', `PineTS ${version}`, 'ta.sma()', 'conserva el comportamiento']) expect(text).toContain(s);
  await expect(app.getByRole('link', { name: 'Abrir ChatGPT' })).toHaveAttribute('href', 'https://chatgpt.com/');
  await expect(app.getByRole('link', { name: 'Abrir Claude' })).toHaveAttribute('href', /claude\.ai/);
});

test('modo equivocado: rechaza las dos combinaciones incorrectas sin ejecutar', async ({ app }) => {
  await runInEditor(app, '($) => { $.pine.plot($.data.close, "x"); }', 'pine');
  await expect(app.locator('.gl-log.error')).toContainText('//@version');
  await runInEditor(app, '//@version=6\nindicator("x")\nplot(close)', 'pinets');
  await expect(app.locator('.gl-log.error')).toContainText(/Pine/);
  await expect(app.locator('dialog[open]')).toHaveCount(0);
  expect(await app.evaluate(() => window.velero.ws.active.chart.indicators().length)).toBe(1);
});

const JS = `($) => {
  const { close } = $.data;
  const { ta, plot, indicator } = $.pine;
  indicator('JS de prueba', { overlay: true });
  plot(ta.sma(close, 20), 'm');
}`;
/** Intenta salir del aislamiento; corre dentro del iframe y dentro del worker. */
async function escape(): Promise<Record<string, string>> {
  const out: Record<string, string> = { origen: self.origin };
  const attempt = async (k: string, f: () => unknown) => { try { await f(); out[k] = 'ABIERTO'; } catch (e) { out[k] = (e as Error).name; } };
  await attempt('fetch', () => fetch('https://data-api.binance.vision/api/v3/time'));
  await attempt('fetchLocal', () => fetch('http://localhost:5173/api/macro/status'));
  await attempt('websocket', () => new Promise((ok, no) => { const w = new WebSocket('wss://data-stream.binance.vision/ws'); w.onopen = ok; w.onerror = () => no(new Error()); }));
  if (typeof document !== 'undefined') {
    await attempt('localStorage', () => localStorage.length);
    await attempt('parent', () => parent.document.title);
  } else await attempt('importScripts', () => (self as any).importScripts('https://cdn.jsdelivr.net/npm/lodash@4/lodash.min.js'));
  return out;
}
test('JavaScript: pide permiso, corre aislado, sin red ni acceso a la app', async ({ app }) => {
  await runInEditor(app, JS, 'pinets');
  await expect(app.getByRole('heading', { name: '¿Ejecutar este código JavaScript?' })).toBeVisible();
  await app.getByRole('button', { name: 'Cancelar' }).click();
  await expect(consoleOf(app)).toContainText('necesita tu permiso');
  await expect(app.locator('iframe[sandbox]')).toHaveCount(0);

  await app.getByRole('button', { name: 'Ejecutar', exact: true }).click();
  await app.getByRole('button', { name: 'Permitir y ejecutar' }).click();
  await runOk(app);
  const js = (await plots(app, await lastId(app))).m;
  const ref = new Map((await plots(app, await addScript(app, '//@version=6\nindicator("p",overlay=true)\nplot(ta.sma(close,20),"m")'))).m);
  const pairs = js.slice(30, -1).map(([t, v]) => [v, ref.get(t)]);
  expect(pairs.length).toBeGreaterThan(1000);
  expect(pairs.filter(([a, b]) => Math.abs(a! - b!) > 1e-6)).toEqual([]);

  await expect(app.locator('iframe[sandbox]').first()).toHaveAttribute('sandbox', 'allow-scripts');
  const frame = app.frames().find((f) => f !== app.mainFrame())!;
  const inFrame = await frame.evaluate(escape);
  console.log('Iframe:', JSON.stringify(inFrame));
  expect(Object.values(inFrame)).not.toContain('ABIERTO');
  const origins = await Promise.all(app.workers().map(async (w) => ({ w, o: await w.evaluate(() => self.origin) })));
  const isolated = origins.filter((x) => x.o === 'null');
  expect(isolated.length).toBeGreaterThan(0);
  for (const { w } of isolated) {
    const r = await w.evaluate(escape);
    console.log('Worker:', JSON.stringify(r));
    expect(Object.values(r)).not.toContain('ABIERTO');
  }
});

test('JavaScript: un bucle infinito se corta solo y un script pesado se puede detener', async ({ app }) => {
  await runInEditor(app, JS.replace('plot(ta', 'while (true) {}\n  plot(ta'), 'pinets');
  await app.getByRole('button', { name: 'Permitir y ejecutar' }).click();
  await expect(app.locator('.gl-log.error')).toContainText('Loop exceeded maximum iterations');
  await runInEditor(app, JS.replace('plot(ta', 'let s = 0;\n  for (let i = 0; i < 300000; i++) s += Math.sin(i);\n  plot(s, "s");\n  plot(ta'), 'pinets');
  await app.getByRole('button', { name: 'Permitir y ejecutar' }).click();
  await app.waitForTimeout(1500);
  await app.getByRole('button', { name: 'Detener' }).click();
  await expect(consoleOf(app)).toContainText('Ejecución detenida', { timeout: 10_000 });
  await expect(app.getByRole('button', { name: 'Ejecutar', exact: true })).toBeEnabled();
  await runInEditor(app, JS, 'pinets');
  await app.getByRole('button', { name: 'Permitir y ejecutar' }).click();
  await runOk(app);
});

test('Pine: detener un script pesado no rompe los demás', async ({ app }) => {
  const id = await addScript(app, CLOSE);
  await runInEditor(app, '//@version=6\nindicator("lento")\nx = 0.0\nfor i = 0 to 400000\n    x += math.sin(i)\nplot(x)\n');
  await app.waitForTimeout(1500);
  await app.getByRole('button', { name: 'Detener' }).click();
  await expect(app.locator('.gl-log.error').first()).toContainText('detenida', { timeout: 10_000 });
  await expect(async () => expect((await plots(app, id)).c.length).toBeGreaterThan(1000)).toPass({ timeout: 30_000 });
});

test('datos faltantes: avisa cuáles faltan', async ({ app }) => {
  await runInEditor(app, '//@version=5\nindicator("macro")\nplot(request.security("TVC:DXY","D",close))\nplot(request.security("ECONOMICS:USGDP","D",close))\nplot(request.earnings("NASDAQ:AAPL"))\nplot(close)\n');
  await runOk(app);
  const row = app.locator('.gl-log.warn', { hasText: 'Faltan datos' });
  await expect(row).toHaveCount(1); // un solo aviso con todo
  await expect(row).toContainText('TVC:DXY');
  await expect(row).toContainText('ECONOMICS:USGDP');
  await expect(row).toContainText('request.earnings()');
});

test('import de una library guardada en «Mis indicadores»', async ({ app }) => {
  await app.evaluate(() => { window.velero.library.add({ name: 'yo/MiLib/1', mode: 'pine', code: '//@version=6\nlibrary("MiLib")\nexport doble(float x) =>\n    x * 2\n' }); });
  const r = await addScript(app, '//@version=6\nindicator("usa")\nimport yo/MiLib/1 as m\nplot(m.doble(close),"x")\nplot(close,"c")').then((id) => plots(app, id), (e: Error) => e.message);
  console.log('import →', typeof r === 'string' ? r : JSON.stringify([r.x.at(-1), r.c.at(-1)]));
  expect(typeof r === 'string' || r.x.at(-2)![1] === r.c.at(-2)![1]! * 2).toBe(true);
});

for (const [name, code] of [
  ['library()', '//@version=6\nlibrary("MiLib")\nexport doble(float x) =>\n    x * 2\nplot(doble(close),"x")'],
  ['str.split() y array.new_line()', '//@version=6\nindicator("h",overlay=true)\nvar a = array.new_line()\na.push(line.new(bar_index,close,bar_index+1,close))\nplot(a.size()+str.split("a,b",",").size(),"x")'],
  ['ticker.heikinashi() en request.security', '//@version=6\nindicator("h")\nplot(request.security(ticker.heikinashi(syminfo.tickerid),timeframe.period,close),"x")'],
  ['request.currency_rate()', '//@version=6\nindicator("h")\nplot(request.currency_rate("USD","EUR"),"x")'],
  ['varip', '//@version=6\nindicator("h")\nvarip int n = 0\nn += 1\nplot(n,"x")'],
  ['matrix y map', '//@version=6\nindicator("h")\nm = matrix.new<float>(2,2,1.0)\nd = map.new<string,float>()\nd.put("a", close)\nplot(m.get(0,0)+d.get("a"),"x")'],
  ['request.security_lower_tf()', '//@version=6\nindicator("h")\na = request.security_lower_tf(syminfo.tickerid,"60",close)\nplot(a.size(),"x")'],
] as const) {
  test(`compatibilidad, se registra el resultado: ${name}`, async ({ app }) => {
    const r = await addScript(app, code).then(async (id) => `se ejecuta; último valor ${JSON.stringify((await plots(app, id)).x?.at(-1))}`, (e: Error) => `error: ${e.message.split('\n')[0]}`);
    test.info().annotations.push({ type: 'resultado', description: r });
    console.log(`${name} → ${r}`);
  });
}
test('compatibilidad, se registra el resultado: fill() entre dos hline()', async ({ app }) => {
  const chart = app.locator('#chart');
  const red = async (code: string) => {
    const id = await addScript(app, code);
    await app.waitForTimeout(1200);
    const url = `data:image/png;base64,${(await chart.screenshot()).toString('base64')}`;
    await app.evaluate((i) => { window.velero.ws.active.chart.indicators().find((x: any) => x.id === i).remove(); }, id);
    return app.evaluate(async (u) => {
      const i = new Image(); i.src = u; await i.decode();
      const x = new OffscreenCanvas(i.width, i.height).getContext('2d')!; x.drawImage(i, 0, 0);
      const d = x.getImageData(0, 0, i.width, i.height).data;
      let n = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k] > 90 && d[k + 2] > 90 && d[k + 1] < 30) n++; // magenta: no lo usa el tema
      return n;
    }, url);
  };
  const head = '//@version=6\nindicator("h")\n';
  const viaPlot = await red(`${head}a=plot(70.0)\nb=plot(30.0)\nfill(a,b,color=color.new(#ff00ff,40))`);
  const viaHline = await red(`${head}a=hline(70)\nb=hline(30)\nfill(a,b,color=color.new(#ff00ff,40))\nplot(50.0)`);
  console.log(`fill() → entre plot(): ${viaPlot} px; entre hline(): ${viaHline} px`);
  expect(viaPlot).toBeGreaterThan(5000);
});
