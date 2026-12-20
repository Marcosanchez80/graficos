// Lista de seguimiento: precios en vivo, listas propias, favoritos y orden.
import type { SymbolDescriptor } from '@luxalgo/vela/plugin';
import { describe, normSymbol, openSymbol, ws } from '../app';
import { load, save } from '../core/boot';
import { ask, h, icon, iconBtn, promptFields, Signal } from '../core/dom';
import { num, price } from '../core/format';
import { changePct, quotes } from '../data/quotes';

type View = 'lists' | 'favs' | 'top';
interface Lists { active: string; sort: Sort; lists: Record<string, string[]>; favs: string[]; view?: View; views?: Record<string, number>; v?: number }
type Sort = 'manual' | 'name' | 'price' | 'change' | 'change-asc';
const B = (...t: string[]) => t.map((x) => `binance:${x}`);
/** USDT se usa como dólar donde no hay otro par en vivo. */
const FOREX = ['kraken:EURUSD', 'kraken:GBPUSD', 'kraken:USDCAD', 'hyperliquid:xyz:JPY', 'kraken:AUDUSD', 'kraken:USDCHF', 'kraken:EURGBP', 'kraken:EURCHF', 'binance:USDTMXN'];
const DEFAULTS: Lists = {
  active: 'Principal', sort: 'manual', favs: [], v: 2,
  lists: {
    Principal: B('BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'HYPEUSDT', 'ZECUSDT', 'DOGEUSDT', 'LINKUSDT', 'AVAXUSDT', 'ADAUSDT', 'TRXUSDT', 'SUIUSDT', 'BCHUSDT', 'DOTUSDT', 'LTCUSDT', 'NEARUSDT', 'AAVEUSDT', 'PEPEUSDT', 'ENAUSDT'),
    Perpetuos: [...B('BTCUSDT.P', 'ETHUSDT.P', 'SOLUSDT.P'), 'hyperliquid:BTC', 'hyperliquid:HYPE'],
    Divisas: FOREX,
    'Oro, índices y acciones': ['GOLD', 'SILVER', 'CL', 'XYZ100', 'SP500', 'EUR', 'NVDA', 'TSLA'].map((x) => `hyperliquid:xyz:${x}`),
  },
};
const st: Lists = load('lists', DEFAULTS);
if (!st.lists[st.active]) st.active = Object.keys(st.lists)[0] ?? 'Principal';
st.lists[st.active] ??= [];
if ((st.v ?? 1) < 2) { // quien ya usaba la app también recibe la lista nueva
  st.lists.Divisas ??= FOREX;
  st.v = 2;
  save('lists', st);
}
const TOP = 25;
const view = (): View => st.view ?? 'lists';
const views = (): Record<string, number> => (st.views ??= {});
const items = (): string[] => view() === 'favs' ? st.favs
  : view() === 'top' ? Object.entries(views()).sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([s]) => s)
    : st.lists[st.active];
const setItems = (l: string[]): void => { if (view() === 'favs') st.favs = l; else if (view() === 'lists') st.lists[st.active] = l; };

export const favsChanged = new Signal();
export const isFav = (symbol: string): boolean => st.favs.includes(normSymbol(symbol));
export function toggleFav(symbol: string): boolean {
  const s = normSymbol(symbol);
  const on = !st.favs.includes(s);
  st.favs = on ? [...st.favs, s] : st.favs.filter((x) => x !== s);
  persist();
  favsChanged.emit();
  return on;
}
/** Suma una visita; la cuenta vive solo en este navegador. */
export function countView(symbol: string): void {
  const s = normSymbol(symbol);
  views()[s] = (views()[s] ?? 0) + 1;
  save('lists', st);
  if (view() === 'top') draw();
}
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
  const pip = /^kraken:/.test(symbol) ? (/JPY$/.test(symbol) ? 3 : 5) : 0; // las divisas se leen con todos sus decimales
  c.last.textContent = pip ? q.last.toLocaleString('es-ES', { minimumFractionDigits: pip, maximumFractionDigits: pip }) : price(q.last);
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
  if (view() === 'top') return l;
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
  const el = h('div', { class: 'gl-wrow', role: 'listitem', draggable: st.sort === 'manual' && view() !== 'top', 'data-symbol': symbol },
    h('button', { class: `gl-star${fav ? ' on' : ''}`, type: 'button', title: 'Favorito', 'aria-label': `Favorito ${d.name}`, 'aria-pressed': String(fav), onclick: () => toggleFav(symbol) }, icon('star', 14)),
    h('button', { class: 'gl-wmain', type: 'button', title: d.hint, onclick: () => openSymbol(symbol) }, h('span', { class: 'gl-wname' }, d.name), h('span', { class: `gl-kind k-${d.kind.toLowerCase()}` }, d.kind), last, pct),
    iconBtn('close', `Quitar ${d.name}`, () => {
      if (view() === 'favs') { toggleFav(symbol); return; }
      if (view() === 'top') delete views()[symbol]; else setItems(items().filter((x) => x !== symbol));
      persist();
    }, 13));
  el.addEventListener('dragstart', () => { dragging = symbol; });
  el.addEventListener('dragover', (e) => e.preventDefault());
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!dragging || dragging === symbol) return;
    const l = items().filter((x) => x !== dragging);
    l.splice(l.indexOf(symbol), 0, dragging);
    setItems(l);
    persist();
  });
  cells.set(symbol, { row: el, last, pct, prev: 0 });
  return el;
}

const EMPTY: Record<View, string> = {
  lists: 'La lista está vacía. Busca un símbolo arriba para agregarlo.',
  favs: 'Todavía no hay favoritos. Toca la estrella del gráfico, o la de cualquier símbolo, para guardarlo aquí.',
  top: 'Aquí aparecerán solos los gráficos que más abras.',
};
const $views = h('div', { class: 'gl-views', role: 'group', 'aria-label': 'Qué mostrar' },
  ...([['lists', 'Listas'], ['favs', 'Favoritos'], ['top', 'Más vistos']] as const).map(([v, t]) => h('button', { type: 'button', 'data-view': v, onclick: () => { st.view = v; persist(); } }, t)));

function draw(): void {
  $views.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view())));
  $bar.hidden = view() !== 'lists';
  $addbox.hidden = view() === 'top';
  const list = sorted();
  for (const [s, off] of unwatch) if (!list.includes(s)) { off(); unwatch.delete(s); }
  cells.clear();
  $rows.replaceChildren(...(list.length ? list.map(row) : [h('p', { class: 'gl-muted pad' }, EMPTY[view()])]));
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
  if (view() === 'favs') { if (!isFav(s)) toggleFav(s); return; }
  const l = st.lists[st.active];
  if (!l.includes(s)) { st.lists[st.active] = [...l, s]; persist(); }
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

const $bar = h('div', { class: 'gl-panelbar' }, $pick, $sort,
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
    }));
const $addbox = h('div', { class: 'gl-addbox' }, $add, $hits);
export const $watchlist = h('section', { class: 'gl-panel', 'aria-label': 'Lista de seguimiento' }, $views, $bar, $addbox, $rows);

export function startWatchlist(): void {
  quotes.changed.on(paint);
  draw();
  setInterval(() => { if (st.sort.startsWith('change') || st.sort === 'price') draw(); }, 15_000);
}
