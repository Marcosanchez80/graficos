import { readFileSync } from 'node:fs';
import { addScript, consoleOf, expect, lastId, openEditor, plots, ready, runInEditor, runOk, test } from './util';

const accept = '.gl-dialog[open] button[type=submit], .gl-dialog[open] footer .primary';

test('los 11 ejemplos se ejecutan sin errores', async ({ app }) => {
  test.setTimeout(240_000);
  const list = await app.evaluate(() => window.velero.library.all().map((i: any) => ({ id: i.id, name: i.name, mode: i.mode })));
  expect(list).toHaveLength(11);
  await app.getByRole('tab', { name: 'Mis indicadores' }).click();
  for (const { id: doc, name, mode } of list) {
    await test.step(name, async () => {
      await app.locator('.gl-card', { has: app.getByText(name, { exact: true }) }).getByRole('button', { name: 'Al gráfico' }).click();
      if (mode === 'pinets') await app.getByRole('button', { name: 'Permitir y ejecutar' }).click();
      const find = () => app.evaluate((d) => window.velero.ws.active.chart.indicators().find((i: any) => i.id.startsWith(`gl:${d}:`))?.id ?? '', doc);
      await expect.poll(find).not.toBe('');
      const id = await find();
      await expect(async () => expect(Object.values(await plots(app, id)).some((s) => s.some((x) => typeof x[1] === 'number'))).toBe(true)).toPass({ timeout: 40_000 });
      await app.evaluate((i) => { window.velero.ws.active.chart.indicators().find((x: any) => x.id === i).remove(); }, id);
    });
  }
  await expect(app.locator('.gl-log.error')).toHaveCount(0);
});

test('guardar, recargar y que todo siga: script, input, dibujo, símbolo y temporalidad', async ({ app }) => {
  await runInEditor(app, '//@version=6\nindicator("Persistente", overlay=true)\nn=input.int(7,"N")\nplot(ta.sma(close,n),"m")\n');
  await runOk(app);
  await app.locator('.gl-monaco .monaco-editor').first().click();
  await app.keyboard.press('Control+s');
  await expect(app.getByLabel('Nombre')).toHaveValue('Persistente');
  await app.locator(accept).first().click();
  await expect(consoleOf(app)).toContainText('guardado en «Mis indicadores»');
  const id = await lastId(app);
  await app.evaluate(async (i) => {
    const c = window.velero.ws.active;
    const h = c.chart.indicators().find((x: any) => x.id === i);
    h.setInputs({ [Object.keys(h.inputValues())[0]]: 33 });
    const now = Date.now();
    c.chart.drawings.add('trendline', { anchors: [{ time: now - 60 * 14_400_000, price: 40_000 }, { time: now - 20 * 14_400_000, price: 45_000 }] });
    c.addNative('rsi');
    await c.setSymbol('binance:ETHUSDT');
    await c.setTimeframe('60');
  }, id);
  const snap = () => app.evaluate((i) => {
    const c = window.velero.ws.active;
    const h = c.chart.indicators().find((x: any) => x.id === i);
    return { symbol: c.symbol, tf: c.timeframe, ids: c.chart.indicators().map((x: any) => x.nativeType ?? x.id).sort(), inputs: JSON.stringify(h?.inputValues()), lib: window.velero.library.all().some((x: any) => x.name === 'Persistente'), doc: window.velero.editor.doc().name };
  }, id);
  await expect.poll(async () => (await snap()).inputs).toContain('33');
  await app.waitForTimeout(1500);
  const before = await snap();
  expect(before.symbol).toBe('binance:ETHUSDT');
  await app.reload();
  await ready(app);
  await expect.poll(snap, { timeout: 40_000 }).toEqual(before);
  await app.evaluate(() => window.velero.ws.active.setSymbol('binance:BTCUSDT'));
  await expect.poll(() => app.evaluate(() => window.velero.ws.active.chart.drawings.all().filter((d: any) => d.type === 'trendline').length)).toBe(1);
  await expect(async () => expect((await plots(app, id)).m.at(-1)![1]).toBeGreaterThan(0)).toPass();
});

test('exportar la copia, restablecer todo e importarla', async ({ app }) => {
  await app.evaluate(async () => { window.velero.library.add({ name: 'Copia X', mode: 'pine', code: '//@version=6\nindicator("c")\nplot(close)' }); await window.velero.ws.active.setSymbol('binance:LTCUSDT'); });
  const settings = () => app.getByRole('button', { name: 'Ajustes y copia de seguridad' }).click();
  await settings();
  const dl = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Exportar copia' }).click();
  const file = await (await dl).path();
  expect(JSON.parse(readFileSync(file, 'utf8')).format).toBe('grafico-local-copia');
  await app.getByRole('button', { name: 'Restablecer todo' }).click();
  await Promise.all([app.waitForEvent('load'), app.getByRole('button', { name: 'Borrar y recargar' }).click()]);
  await ready(app);
  expect(await app.evaluate(() => [window.velero.ws.active.symbol, window.velero.library.all().length])).toEqual(['binance:BTCUSDT', 11]);
  await settings();
  const chooser = app.waitForEvent('filechooser');
  await app.getByRole('button', { name: 'Importar copia' }).click();
  await (await chooser).setFiles(file);
  await Promise.all([app.waitForEvent('load'), app.getByRole('button', { name: 'Reemplazar y recargar' }).click()]);
  await ready(app);
  expect(await app.evaluate(() => [window.velero.ws.active.symbol, window.velero.library.all().some((i: any) => i.name === 'Copia X')])).toEqual(['binance:LTCUSDT', true]);
});

test('editor: renombrar, duplicar, exportar .pine e importar .js', async ({ app }) => {
  await openEditor(app);
  const bar = app.locator('.gl-editor .gl-toolbar');
  const doc = () => app.evaluate(() => window.velero.editor.doc());
  await app.evaluate(() => window.velero.editor.set('//@version=6\nindicator("IO")\nplot(close)\n', 'pine'));
  await bar.getByRole('button', { name: 'Renombrar' }).click();
  await app.getByLabel('Nombre').fill('Prueba IO');
  await app.locator(accept).first().click();
  await expect.poll(async () => (await doc()).name).toBe('Prueba IO');
  const dl = app.waitForEvent('download');
  await bar.getByRole('button', { name: 'Exportar' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe('Prueba IO.pine');
  expect(readFileSync(await d.path(), 'utf8')).toContain('indicator("IO")');
  await bar.getByRole('button', { name: 'Duplicar' }).click();
  expect((await doc()).name).toBe('Prueba IO (copia)');
  const ch = app.waitForEvent('filechooser');
  await bar.getByRole('button', { name: 'Importar' }).click();
  await (await ch).setFiles({ name: 'otro.js', mimeType: 'text/javascript', buffer: Buffer.from('($) => { $.pine.plot($.data.close, "x"); }') });
  await app.getByRole('button', { name: 'Descartar y seguir' }).click();
  await expect.poll(async () => { const x = await doc(); return [x.name, x.mode]; }).toEqual(['otro', 'pinets']);
});

test('alertas de precio: por encima, lejana y cruce, con notificación e historial', async ({ app }) => {
  await app.evaluate(() => { const w = window as any; w.shown = []; w.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor(t: string) { w.shown.push(t); } }; });
  const shown = () => app.evaluate(() => (window as any).shown.length as number);
  const last = () => app.evaluate(() => (window.velero.quotes.get('binance:BTCUSDT')?.last ?? 0) as number);
  await expect.poll(last).toBeGreaterThan(0);
  await app.getByRole('tab', { name: 'Alertas' }).click();
  await app.getByRole('button', { name: 'Crear alerta' }).first().click();
  const dlg = app.locator('dialog[open]');
  await dlg.locator('select[name=cond]').selectOption('above');
  await dlg.locator('input[name=price]').fill(String(Math.round((await last()) * 0.9)));
  await dlg.getByRole('button', { name: 'Crear alerta' }).click();
  await expect.poll(shown).toBe(1);
  await expect(app.locator('.gl-alert.off')).toHaveCount(1); // «una vez»: queda pausada
  await app.evaluate((p) => { window.velero.addAlert({ symbol: 'binance:BTCUSDT', cond: 'above', price: p * 1.5, once: true }); }, await last());
  await app.waitForTimeout(4000);
  expect(await shown()).toBe(1); // la lejana no dispara
  // Cruce con el precio real: nivel pegado al último precio, y se espera el movimiento.
  const p = await last();
  await app.evaluate((v) => { for (const d of [-0.005, 0.005]) window.velero.addAlert({ symbol: 'binance:BTCUSDT', cond: 'cross', price: v + d, once: false }); }, p);
  await expect.poll(shown, { timeout: 90_000 }).toBeGreaterThan(1);
  expect((await app.evaluate(() => window.velero.alertHistory())).length).toBeGreaterThan(1);
  await expect(app.getByText('Solo funcionan con la app abierta').first()).toBeVisible();
});

test('lógica de disparo de alertas', async ({ app }) => {
  test.skip(!!process.env.VELERO_URL, 'importa módulos del código fuente, que la versión compilada no tiene');
  const r = await app.evaluate(async () => {
    const { triggers: t } = await import('/src/ui/alerts.ts' as string);
    return [t('cross', 10, 9, 10), t('cross', 10, 11, 10), t('cross', 10, 10, 11), t('cross', 10, undefined, 12), t('above', 10, 11, 12), t('above', 10, 9, 12), t('below', 10, 11, 9), t('below', 10, 9, 8), t('below', 10, undefined, 8)];
  });
  expect(r).toEqual([true, true, false, false, false, true, true, false, true]);
});

test('alertcondition() y alert(): disparan en la vela en curso, sin repetir el historial', async ({ app }) => {
  await app.evaluate(() => window.velero.ws.active.setTimeframe('1'));
  await addScript(app, '//@version=6\nindicator("Avisador")\nalertcondition(true, "Siempre", "mensaje de alertcondition")\nif barstate.islast\n    alert("mensaje de alert", alert.freq_once_per_bar)\nplot(close)');
  const log = () => app.evaluate(() => window.velero.alertHistory() as { title: string; text: string }[]);
  await expect.poll(async () => JSON.stringify(await log()), { timeout: 100_000 }).toContain('mensaje de alertcondition');
  await expect.poll(async () => JSON.stringify(await log()), { timeout: 100_000 }).toContain('mensaje de alert"');
  const all = await log();
  console.log(all.length, JSON.stringify(all.slice(0, 3)));
  expect(all.length).toBeLessThan(12);
});

test('probador de estrategias: métricas de PineTS, curva y operaciones coherentes', async ({ app }) => {
  await app.evaluate(() => { window.velero.ws.on('script:run', (r: any) => { if (r.kind === 'strategy') (window as any).run = r; }); });
  await app.getByRole('tab', { name: 'Mis indicadores' }).click();
  await app.locator('.gl-card', { has: app.getByText('Estrategia: cruce con stop', { exact: true }) }).getByRole('button', { name: 'Al gráfico' }).click();
  await expect.poll(() => app.evaluate(() => !!(window as any).run), { timeout: 60_000 }).toBe(true);
  await app.getByRole('button', { name: 'Editor Pine' }).first().click();
  await app.getByRole('tab', { name: 'Probador de estrategias' }).click();
  await expect(app.getByText('Ganancia neta')).toBeVisible();
  await expect(app.locator('.gl-equity path.line')).toHaveCount(1);
  const r = await app.evaluate(async () => {
    const x = (window as any).run;
    const t = await x.trades();
    const closed = t.filter((y: any) => !y.open);
    return { s: { ...x.strategy }, n: t.length, closed: closed.length, sum: closed.reduce((a: number, y: any) => a + y.pnl, 0) };
  });
  console.log('Estrategia:', JSON.stringify(r));
  expect(r.closed).toBeGreaterThan(5);
  expect(await app.locator('.gl-tester tbody tr').count()).toBe(r.n);
  expect(r.s.wins + r.s.losses + r.s.even).toBe(r.closed);
  // La ganancia neta ya descuenta la comisión de entrada (0,05 %) de la posición que siga abierta.
  const openFee = Math.abs(r.s.position ?? 0) * (r.s.avgPrice ?? 0) * 0.0005;
  expect(Math.abs(r.sum - openFee - r.s.netPnl)).toBeLessThan(0.01);
});
