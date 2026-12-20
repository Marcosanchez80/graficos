// Lista de seguimiento: precios en vivo, listas propias, favoritos y orden.
import type { SymbolDescriptor } from '@luxalgo/vela/plugin';
import { describe, normSymbol, openSymbol, ws } from '../app';
import { load, save } from '../core/boot';
import { ask, h, icon, iconBtn, promptFields } from '../core/dom';
import { num, price } from '../core/format';
import { changePct, quotes } from '../data/quotes';

interface Lists { active: string; sort: Sort; lists: Record<string, string[]>; favs: string[] }
type Sort = 'manual' | 'name' | 'price' | 'change' | 'change-asc';
const B = (...t: string[]) => t.map((x) => `binance:${x}`);
const DEFAULTS: Lists = {
  active: 'Principal', sort: 'manual', favs: [],
  lists: {
    Principal: B('BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'HYPEUSDT', 'ZECUSDT', 'DOGEUSDT', 'LINKUSDT', 'AVAXUSDT', 'ADAUSDT', 'TRXUSDT', 'SUIUSDT', 'BCHUSDT', 'DOTUSDT', 'LTCUSDT', 'NEARUSDT', 'AAVEUSDT', 'PEPEUSDT', 'ENAUSDT'),
    Perpetuos: [...B('BTCUSDT.P', 'ETHUSDT.P', 'SOLUSDT.P'), 'hyperliquid:BTC', 'hyperliquid:HYPE'],
    'Oro, índices y acciones': ['GOLD', 'SILVER', 'CL', 'XYZ100', 'SP500', 'EUR', 'NVDA', 'TSLA'].map((x) => `hyperliquid:xyz:${x}`),
  },
};
const st: Lists = load('lists', DEFAULTS);
if (!st.lists[st.active]) st.active = Object.keys(st.lists)[0] ?? 'Principal';
st.lists[st.active] ??= [];
const items = (): string[] => st.lists[st.active];
const persist = (): void => { save('lists', st); draw(); };

const unwatch = new Map<string, () => void>();
const $rows = h('div', { class: 'gl-watch', role: 'list' });
const $pick = h('select', { 'aria-label': 'Lista', onchange: () => { st.active = $pick.value; persist(); } });
const $sort = h('select', { 'aria-label': 'Ordenar', onchange: () => { st.sort = $sort.value as Sort; persist(); } },
  ...([['manual', 'Mi orden'], ['name', 'Nombre'], ['price', 'Precio'], ['change', '% mayor'], ['change-asc', '% menor']] as const).map(([v, t]) => h('option', { value: v }, t)));
const $add = h('input', { type: 'search', placeholder: 'Agregar símbolo…', 'aria-label': 'Agregar símbolo a la lista', autocomplete: 'off' });
const $hits = h('div', { class: 'gl-hits', hidden: true });

interface Cells { row: HTMLElement; last: HTMLElement; pct: HTMLElement; prev: number }
const cells = new Map<string, Cells>();

function paint(symbol: string): void {
  const c = cells.get(symbol);
  const q = quotes.get(symbol);
  if (!c || !q) return;
  c.last.textContent = price(q.last);
  if (c.prev && q.last !== c.prev) {
    c.last.classList.remove('up', 'down');
    void c.last.offsetWidth; // reinicia el destello
    c.last.classList.add(q.last > c.prev ? 'up' : 'down');
  }
  c.prev = q.last;
  const p = changePct(q);
  c.pct.textContent = p === null ? '—' : `${p > 0 ? '+' : ''}${num(p)} %`;
  c.pct.className = `gl-pct ${p === null ? '' : p >= 0 ? 'pos' : 'neg'}`;
}

function sorted(): string[] {
  const l = [...items()];
  const by = (f: (s: string) => number, dir = -1) => l.sort((a, b) => dir * ((f(a) || 0) - (f(b) || 0)));
  if (st.sort === 'name') l.sort((a, b) => describe(a).name.localeCompare(describe(b).name));
  else if (st.sort === 'price') by((s) => quotes.get(s)?.last ?? 0);
  else if (st.sort === 'change') by((s) => changePct(quotes.get(s)) ?? -Infinity);
  else if (st.sort === 'change-asc') by((s) => changePct(quotes.get(s)) ?? Infinity, 1);
  return [...l.filter((s) => st.favs.includes(s)), ...l.filter((s) => !st.favs.includes(s))];
}

let dragging: string | null = null;
function row(symbol: string): HTMLElement {
  const d = describe(symbol);
  const fav = st.favs.includes(symbol);
  const last = h('span', { class: 'gl-last' }, '…');
  const pct = h('span', { class: 'gl-pct' }, '');
  const el = h('div', { class: 'gl-wrow', role: 'listitem', draggable: st.sort === 'manual', 'data-symbol': symbol },
    h('button', { class: `gl-star${fav ? ' on' : ''}`, type: 'button', title: 'Favorito', 'aria-label': `Favorito ${d.name}`, 'aria-pressed': String(fav), onclick: () => { st.favs = fav ? st.favs.filter((x) => x !== symbol) : [...st.favs, symbol]; persist(); } }, icon('star', 14)),
    h('button', { class: 'gl-wmain', type: 'button', title: d.hint, onclick: () => openSymbol(symbol) }, h('span', { class: 'gl-wname' }, d.name), h('span', { class: `gl-kind k-${d.kind.toLowerCase()}` }, d.kind), last, pct),
    iconBtn('close', `Quitar ${d.name}`, () => { st.lists[st.active] = items().filter((x) => x !== symbol); persist(); }, 13));
  el.addEventListener('dragstart', () => { dragging = symbol; });
  el.addEventListener('dragover', (e) => e.preventDefault());
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!dragging || dragging === symbol) return;
    const l = items().filter((x) => x !== dragging);
    l.splice(l.indexOf(symbol), 0, dragging);
    st.lists[st.active] = l;
    persist();
  });
  cells.set(symbol, { row: el, last, pct, prev: 0 });
  return el;
}

function draw(): void {
  const list = sorted();
  for (const [s, off] of unwatch) if (!list.includes(s)) { off(); unwatch.delete(s); }
  cells.clear();
  $rows.replaceChildren(...(list.length ? list.map(row) : [h('p', { class: 'gl-muted pad' }, 'La lista está vacía. Busca un símbolo arriba para agregarlo.')]));
  for (const s of list) { if (!unwatch.has(s)) unwatch.set(s, quotes.watch(s)); paint(s); }
  $pick.replaceChildren(...Object.keys(st.lists).map((n) => h('option', { value: n, selected: n === st.active }, n)));
  $sort.value = st.sort;
  markActive();
}
export function markActive(): void {
  let cur = '';
  try { cur = normSymbol(ws().active.symbol); } catch { /* todavía no hay gráfico */ }
  for (const [s, c] of cells) c.row.classList.toggle('active', s === cur);
}

export function addSymbol(symbol: string): void {
  const s = normSymbol(symbol);
  if (!items().includes(s)) { st.lists[st.active] = [...items(), s]; persist(); }
}

let pool: SymbolDescriptor[] = [];
function search(): void {
  const t = $add.value.trim().toUpperCase().replace(/[/\s]/g, '');
  if (!t) { $hits.hidden = true; return; }
  pool = ws().chart.data.symbols();
  const key = (d: SymbolDescriptor) => d.ticker.toUpperCase().replace(/[-/]/g, '');
  const hits = pool.filter((d) => key(d).includes(t)).sort((a, b) => Number(!key(a).startsWith(t)) - Number(!key(b).startsWith(t)) || a.ticker.length - b.ticker.length).slice(0, 30);
  $hits.replaceChildren(...(hits.length ? hits.map((d) => {
    const s = `${d.provider}:${d.ticker}`;
    const x = describe(s);
    return h('button', { class: 'gl-row', type: 'button', onclick: () => { addSymbol(s); $add.value = ''; $hits.hidden = true; } }, h('b', {}, x.name), h('span', { class: `gl-kind k-${x.kind.toLowerCase()}` }, x.kind), h('small', {}, x.hint));
  }) : [h('p', { class: 'gl-muted pad' }, 'Ningún símbolo coincide.')]));
  $hits.hidden = false;
}
$add.addEventListener('input', search);
$add.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $hits.querySelector('button')?.click(); if (e.key === 'Escape') $hits.hidden = true; });
document.addEventListener('pointerdown', (e) => { if (!$hits.contains(e.target as Node) && e.target !== $add) $hits.hidden = true; });

export const $watchlist = h('section', { class: 'gl-panel', 'aria-label': 'Lista de seguimiento' },
  h('div', { class: 'gl-panelbar' }, $pick, $sort,
    iconBtn('plus', 'Lista nueva', async () => {
      const r = await promptFields('Lista nueva', [{ key: 'name', label: 'Nombre' }], 'Crear');
      if (r?.name && !st.lists[r.name]) { st.lists[r.name] = []; st.active = r.name; persist(); }
    }),
    iconBtn('close', 'Eliminar esta lista', async () => {
      if (Object.keys(st.lists).length < 2) { ws().toast('Debe quedar al menos una lista.'); return; }
      if (!(await ask('Eliminar lista', `¿Eliminar «${st.active}» y sus ${items().length} símbolos de la lista?`, 'Eliminar', { danger: true }))) return;
      delete st.lists[st.active];
      st.active = Object.keys(st.lists)[0];
      persist();
    })),
  h('div', { class: 'gl-addbox' }, $add, $hits), $rows);

export function startWatchlist(): void {
  quotes.changed.on(paint);
  draw();
  setInterval(() => { if (st.sort.startsWith('change') || st.sort === 'price') draw(); }, 15_000);
}
