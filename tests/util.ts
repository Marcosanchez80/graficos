import { expect, test as base, type Page } from '@playwright/test';

export type Series = Record<string, [number, number | null][]>;
declare global { interface Window { velero: any } }

/** Abre la app limpia y falla si la página lanza un error. */
export const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('./');
    await ready(page);
    await use(page);
    expect(errors, 'errores de la página').toEqual([]);
  },
});
export { expect };

export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => window.velero && !document.getElementById('splash'), null, { timeout: 60_000 });
}

/** Agrega un script por la vía pública de Vela y devuelve su identificador cuando terminó. */
export function addScript(page: Page, code: string, id = `gl:test${Math.random().toString(36).slice(2, 7)}:a`, language = 'pine'): Promise<string> {
  return page.evaluate(([c, i, l]) => new Promise<string>((ok, no) => {
    const w = window.velero.ws;
    const offs = [w.on('script:run', (r: any) => { if (r.id === i) { offs.forEach((f) => f()); ok(i); } }),
      w.active.chart.on('indicator:error', (e: any) => { if (e.id === i) { offs.forEach((f) => f()); no(new Error(e.error.message)); } })];
    w.active.addExternalIndicator({ id: i, name: 'prueba', script: c, language: l });
  }), [code, id, language] as const);
}
export function plots(page: Page, id: string): Promise<Series> {
  return page.evaluate(async (i) => {
    const h = window.velero.ws.cells().flatMap((c: any) => c.chart.indicators()).find((x: any) => x.id === i);
    const c = await h.context(['plots']);
    return Object.fromEntries(Object.entries(c?.plots ?? {}).map(([k, a]: any) => [k, a.map((p: any) => [p.time, p.value ?? null])]));
  }, id);
}

export const CLOSE = '//@version=6\nindicator("cierres", overlay=true)\nplot(close, "c")\n';
export const REST: Record<string, string> = { '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '120': '2h', '240': '4h', '360': '6h', '480': '8h', '720': '12h', D: '1d', '4320': '3d', W: '1w', M: '1M' };

/** Velas CERRADAS de la API REST de Binance: apertura → cierre. */
export async function klines(symbol: string, interval: string, limit = 300): Promise<Map<number, number>> {
  const url = symbol.endsWith('.P') ? `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol.slice(0, -2)}` : `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}`;
  const r = await fetch(`${url}&interval=${interval}&limit=${limit}`);
  if (!r.ok) throw new Error(`Binance respondió ${r.status}`);
  const rows = (await r.json()) as [number, string, string, string, string, string, number][];
  return new Map(rows.filter((k) => k[6] < Date.now() - 2000).map((k) => [k[0], Number(k[4])]));
}
/** Compara las últimas velas cerradas; exige al menos `min` coincidencias y ninguna diferencia. */
export function sameCloses(mine: [number, number | null][], ref: Map<number, number>, min: number): void {
  const own = new Map(mine);
  const common = [...ref].filter(([t]) => own.has(t));
  expect(common.length, 'velas en común').toBeGreaterThanOrEqual(min);
  expect(common.filter(([t, v]) => Math.abs(own.get(t)! - v) > 1e-9 * v)).toEqual([]);
  expect(Math.max(...own.keys())).toBeGreaterThanOrEqual(Math.max(...ref.keys()));
}

export async function openEditor(page: Page): Promise<void> {
  const ed = page.locator('.gl-monaco .monaco-editor').first();
  if (!(await ed.isVisible())) await page.getByRole('button', { name: 'Editor Pine' }).first().click();
  await expect(ed).toBeVisible();
}
/** Pega el código en un script nuevo y lo ejecuta con el botón, como el usuario. */
export async function runInEditor(page: Page, code: string, mode: 'pine' | 'pinets' = 'pine'): Promise<void> {
  await openEditor(page);
  await page.evaluate(async ([c, m]) => { document.querySelector('.gl-console')!.replaceChildren(); await window.velero.editor.set(c, m); }, [code, mode]);
  await page.getByRole('button', { name: 'Ejecutar', exact: true }).click();
}
export const consoleOf = (page: Page) => page.locator('.gl-console');
export const runOk = (page: Page) => expect(consoleOf(page)).toContainText('Listo en', { timeout: 90_000 });
export const lastId = (page: Page): Promise<string> => page.evaluate(() => window.velero.ws.active.chart.indicators().filter((i: any) => i.id.startsWith('gl:')).at(-1).id);
