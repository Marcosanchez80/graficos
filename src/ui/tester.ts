// Probador de estrategias: muestra solo lo que calcula PineTS.
import type { StrategyState, StrategyTrade } from '@luxalgo/vela/plugin';
import type { WorkspaceScriptRun } from '@luxalgo/vela/workspace';
import { setUi, toast, ui, uiChanged, ws } from '../app';
import { h } from '../core/dom';
import { num, price, when } from '../core/format';

const runs = new Map<string, WorkspaceScriptRun>();
let selected = '';
const $pick = h('select', { 'aria-label': 'Estrategia', onchange: () => { selected = $pick.value; void draw(); } });
const $body = h('div', { class: 'gl-tester' });

const METRICS: [keyof StrategyState, string, 'money' | 'int' | 'pct' | 'ratio'][] = [
  ['netPnl', 'Ganancia neta', 'money'], ['grossProfit', 'Ganancia bruta', 'money'], ['grossLoss', 'Pérdida bruta', 'money'], ['openPnl', 'Resultado abierto', 'money'], ['equity', 'Capital', 'money'], ['initialCapital', 'Capital inicial', 'money'],
  ['maxDrawdown', 'Caída máxima', 'money'], ['maxRunup', 'Subida máxima', 'money'], ['wins', 'Ganadoras', 'int'], ['losses', 'Perdedoras', 'int'], ['even', 'Empatadas', 'int'], ['position', 'Posición actual', 'ratio'], ['avgPrice', 'Precio medio', 'ratio'],
  ['sharpe', 'Sharpe', 'ratio'], ['sortino', 'Sortino', 'ratio'], ['cagr', 'CAGR', 'pct'], ['buyHoldPnl', 'Comprar y mantener', 'money'], ['buyHoldPct', 'Comprar y mantener %', 'pct'], ['outperformance', 'Diferencia contra mantener', 'money'],
];

/** Capital después de cada cierre: capital inicial más la suma de los `pnl` de PineTS. */
export function equityCurve(initial: number, trades: readonly StrategyTrade[]): { t: number; v: number }[] {
  const closed = trades.filter((t) => !t.open && t.exit && Number.isFinite(t.pnl)).sort((a, b) => a.exit!.time - b.exit!.time);
  let v = initial;
  return [{ t: closed[0]?.entry.time ?? 0, v }, ...closed.map((t) => ({ t: t.exit!.time, v: (v += t.pnl!) }))];
}

function chart(points: { t: number; v: number }[]): Element {
  const W = 900, H = 180, L = 70, B = 20;
  const vs = points.map((p) => p.v);
  const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const t0 = points[0].t, dt = points.at(-1)!.t - t0 || 1;
  const x = (t: number) => L + ((t - t0) / dt) * (W - L - 8);
  const y = (v: number) => 8 + (1 - (v - lo) / span) * (H - B - 16);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const base = y(points[0].v);
  const el = h('div', { class: 'gl-equity', role: 'img', 'aria-label': `Curva de capital: de ${num(points[0].v)} a ${num(vs.at(-1))}` });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${[lo, (lo + hi) / 2, hi].map((v) => `<line x1="${L}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${num(v, 0)}</text>`).join('')}
    <line x1="${L}" x2="${W - 8}" y1="${base}" y2="${base}" class="base"/><path d="${line}" class="line"/>
    <text x="${L}" y="${H - 4}">${when(t0).split(',')[0]}</text><text x="${W - 8}" y="${H - 4}" text-anchor="end">${when(points.at(-1)!.t).split(',')[0]}</text></svg>`;
  return el;
}

let drawing = 0;
async function draw(): Promise<void> {
  if (!ui.bottom || ui.bottomTab !== 'tester') return;
  const live = new Set(ws().cells().flatMap((c) => c.chart.indicators().map((i) => i.id)));
  for (const id of runs.keys()) if (!live.has(id)) runs.delete(id);
  if (!runs.has(selected)) selected = [...runs.keys()].at(-1) ?? '';
  $pick.replaceChildren(...[...runs.values()].map((r) => h('option', { value: r.id, selected: r.id === selected }, r.title)));
  $pick.hidden = runs.size < 2;
  const run = runs.get(selected);
  if (!run?.strategy) { $body.replaceChildren(h('p', { class: 'gl-muted pad' }, 'No hay ninguna estrategia en el gráfico. Agrega un script con strategy(); en «Mis indicadores» hay un ejemplo.')); return; }
  const n = ++drawing;
  const trades = [...(await run.trades())];
  if (n !== drawing) return;
  const s = run.strategy;
  const fmt = (k: string, v: number) => (k === 'int' ? num(v, 0) : k === 'pct' ? `${num(v)} %` : num(v));
  const curve = equityCurve(s.initialCapital, trades);
  $body.replaceChildren(
    h('p', { class: 'gl-muted' }, `${run.title}, ${ws().cell(run.cell)?.symbol ?? ''} ${ws().cell(run.cell)?.timeframe ?? ''}. Métricas calculadas por PineTS sobre las velas cargadas.`),
    h('dl', { class: 'gl-metrics' }, ...METRICS.filter(([k]) => Number.isFinite(s[k])).map(([k, name, f]) => h('div', {}, h('dt', {}, name), h('dd', { class: f === 'money' && (s[k] as number) < 0 ? 'neg' : '' }, fmt(f, s[k] as number))))),
    h('h3', {}, 'Curva de capital (al cierre de cada operación)'),
    curve.length > 1 ? chart(curve) : h('p', { class: 'gl-muted' }, 'Todavía no hay operaciones cerradas.'),
    h('h3', {}, `Operaciones (${trades.length})`),
    h('div', { class: 'gl-tablewrap' }, h('table', { class: 'gl-table' },
      h('thead', {}, h('tr', {}, ...['#', 'Lado', 'Cantidad', 'Entrada', 'Precio', 'Salida', 'Precio', 'Resultado'].map((x) => h('th', {}, x)))),
      h('tbody', {}, ...trades.map((t, i) => h('tr', {}, h('td', {}, i + 1), h('td', {}, t.side === 'long' ? 'Largo' : 'Corto'), h('td', {}, num(t.qty, 4)), h('td', {}, when(t.entry.time)), h('td', {}, price(t.entry.price)),
        h('td', {}, t.exit ? when(t.exit.time) : 'Abierta'), h('td', {}, t.exit ? price(t.exit.price) : '—'), h('td', { class: (t.pnl ?? 0) < 0 ? 'neg' : 'pos' }, num(t.pnl)))).reverse())),
    ));
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function startTester(): void {
  ws().on('script:run', (run) => {
    if (run.kind !== 'strategy') return;
    const isNew = !runs.has(run.id);
    runs.set(run.id, run);
    if (isNew) {
      selected = run.id;
      if (!(ui.bottom && ui.bottomTab === 'tester')) toast(`«${run.title}» calculada. Ábrela en el Probador de estrategias.`, 'success');
    }
    clearTimeout(timer);
    timer = setTimeout(() => void draw(), 150);
  });
  uiChanged.on(() => void draw());
  void draw();
}
export const openTester = (): void => setUi({ bottom: true, bottomTab: 'tester' });
export const $tester = h('div', { class: 'gl-testerwrap' }, h('div', { class: 'gl-toolbar' }, $pick), $body);
