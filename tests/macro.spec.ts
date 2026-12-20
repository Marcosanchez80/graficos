import { getText } from '../plugins/macro/http';
import { consoleOf, expect, lastId, plots, runInEditor, runOk, test } from './util';

const X: [string, string][] = [['EUM2', 'FX:EURUSD'], ['CAM2', 'FX_IDC:CADUSD'], ['GBM2', 'FX:GBPUSD'], ['CHM2', 'FX_IDC:CHFUSD'], ['RUM2', 'FX_IDC:RUBUSD'], ['NZM2', 'FX_IDC:NZDUSD'], ['FIM2', 'FX:EURUSD'], ['CNM2', 'FX_IDC:CNYUSD'], ['TWM2', 'FX_IDC:TWDUSD'], ['HKM2', 'FX_IDC:HKDUSD'], ['INM2', 'FX_IDC:INRUSD'], ['JPM2', 'FX_IDC:JPYUSD'], ['PHM2', 'FX_IDC:PHPUSD'], ['SGM2', 'FX_IDC:SGDUSD'], ['BRM2', 'FX_IDC:BRLUSD'], ['COM2', 'FX_IDC:COPUSD'], ['MXM2', 'FX_IDC:MXNUSD'], ['AEM2', 'FX_IDC:AEDUSD'], ['TRM2', 'FX_IDC:TRYUSD'], ['ZAM2', 'FX_IDC:ZARUSD']];
const code = `//@version=5
indicator("M2 global de prueba", overlay=false)
usm2 = request.security("ECONOMICS:USM2", timeframe.period, close)
${X.map(([m, f]) => `${m.toLowerCase()} = request.security("ECONOMICS:${m}*${f}", timeframe.period, close)`).join('\n')}
total = usm2 + ${X.map(([m]) => m.toLowerCase()).join(' + ')}
plot(total, "total")
plot(usm2, "USM2")
${X.map(([m]) => `plot(${m.toLowerCase()}, "${m}", display=display.none)`).join('\n')}
`;

async function fredM2(): Promise<[number, number][]> {
  const t = await getText('https://fred.stlouisfed.org/graph/fredgraph.csv?id=M2SL', { timeoutMs: 20_000 }); // reintenta: FRED rechaza pedidos seguidos
  if (!t.startsWith('observation_date')) throw new Error(`FRED no entregó la serie: ${t.slice(0, 80)}`);
  return t.trim().split('\n').slice(1).map((l) => l.split(',')).filter((r) => r[1] && r[1].trim() !== '.').map(([d, v]) => [Date.parse(d), Number(v) * 1e9]);
}

test('M2 global de 21 economías: valor en todas las velas y USM2 igual a FRED', async ({ app }) => {
  test.setTimeout(240_000);
  await app.evaluate(() => window.velero.ws.active.setTimeframe('D'));
  await runInEditor(app, code);
  await runOk(app);
  const p = await plots(app, await lastId(app));
  expect(Object.keys(p)).toHaveLength(22);
  expect(p.total.length).toBeGreaterThan(1400);
  for (const [k, s] of Object.entries(p)) expect(s.filter((x) => x[1] === null || !(x[1]! > 0)), k).toEqual([]);
  const end = p.total.at(-1)!;
  console.log(`M2 global: ${(end[1]! / 1e12).toFixed(2)} billones de USD el ${new Date(end[0]).toISOString().slice(0, 10)}`);
  console.log(Object.entries(p).slice(1).map(([k, s]) => `${k} ${(s.at(-1)![1]! / 1e12).toFixed(2)}`).join(', '));
  expect(end[1]).toBeGreaterThan(110e12);
  expect(end[1]).toBeLessThan(140e12);
  const fred = await fredM2();
  const wrong = p.USM2.filter(([t, v]) => Math.abs(v! - fred.filter((f) => f[0] <= t).at(-1)![1]) > 1);
  expect(wrong).toEqual([]);
  await expect(consoleOf(app)).toContainText('Datos macro aproximados');
  await expect(consoleOf(app)).toContainText('INM2');
});

test('M2 global en 4h y semanal también tiene valor', async ({ app }) => {
  await runInEditor(app, code);
  await runOk(app);
  const id = await lastId(app);
  for (const tf of ['240', 'W']) {
    await app.evaluate((t) => window.velero.ws.active.setTimeframe(t), tf);
    await expect(async () => {
      const t = (await plots(app, id)).total;
      expect(t[1][0] - t[0][0]).toBe(tf === 'W' ? 604_800_000 : 14_400_000);
      expect(t.filter((x) => x[1] === null)).toEqual([]);
    }).toPass({ timeout: 60_000 });
  }
});

test('abrir ECONOMICS y FX como símbolos, con expresiones', async ({ app }) => {
  test.skip(!!process.env.VELERO_URL, 'importa módulos del código fuente, que la versión compilada no tiene');
  const r = await app.evaluate(async () => {
    const { parseExpression } = await import('/src/data/macro.ts' as string);
    const c = window.velero.ws.active;
    await c.setTimeframe('M');
    const read = async (s: string): Promise<number> => {
      await c.setSymbol(s);
      await c.chart.ready();
      const id = `gl:m${Math.random().toString(36).slice(2)}:a`;
      return new Promise((ok) => {
        const off = window.velero.ws.on('script:run', async (x: any) => {
          if (x.id !== id) return;
          off();
          const h = c.chart.indicators().find((y: any) => y.id === id);
          const a: any = Object.values((await h.context(['plots'])).plots)[0];
          ok(a.at(-1).value);
        });
        c.addExternalIndicator({ id, name: 'x', language: 'pine', script: '//@version=6\nindicator("x")\nplot(close)' });
      });
    };
    let bad = '';
    try { parseExpression('USM2*(', 'ECONOMICS'); } catch (e) { bad = (e as Error).message; }
    return { us: await read('economics:USM2'), eur: await read('fx:EURUSD'), half: await read('economics:(USM2+USM2)/4'), bad };
  });
  expect(r.us).toBeGreaterThan(20e12);
  expect(Math.abs(r.half / r.us - 0.5)).toBeLessThan(1e-9);
  expect(r.eur).toBeGreaterThan(0.8);
  expect(r.eur).toBeLessThan(1.6);
  expect(r.bad).toContain('No se entiende');
});
