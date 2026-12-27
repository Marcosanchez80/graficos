// Alertas de precio y de scripts. Solo funcionan con la app abierta.
import type { ChartCell } from '@luxalgo/vela/workspace';
import { describe, normSymbol, toast, ws } from '../app';
import { load, save } from '../core/boot';
import { h, iconBtn, modal, Signal } from '../core/dom';
import { price, when } from '../core/format';
import { quotes } from '../data/quotes';
import { barWindow } from '../data/timeframes';

export type Cond = 'cross' | 'above' | 'below';
export interface PriceAlert { id: string; symbol: string; cond: Cond; price: number; once: boolean; active: boolean; note: string; created: number }
interface Fired { at: number; title: string; text: string }
const COND: Record<Cond, string> = { cross: 'Cruza', above: 'Por encima de', below: 'Por debajo de' };

let alerts = load<PriceAlert[]>('alerts', []);
let history = load<Fired[]>('alertlog', []);
const changed = new Signal();
const commit = (): void => { save('alerts', alerts); sync(); changed.emit(); };

/** Lógica pura: ¿el paso de `prev` a `now` dispara la alerta? Sin precio previo, solo disparan «por encima» y «por debajo». */
export function triggers(cond: Cond, level: number, prev: number | undefined, now: number): boolean {
  if (cond === 'above') return now > level && (prev === undefined || prev <= level);
  if (cond === 'below') return now < level && (prev === undefined || prev >= level);
  return prev !== undefined && ((prev < level && now >= level) || (prev > level && now <= level));
}

const prev = new Map<string, number>(); // último precio visto por alerta
const watching = new Map<string, () => void>();

function sync(): void {
  const need = new Set(alerts.filter((a) => a.active).map((a) => a.symbol));
  for (const [s, off] of watching) if (!need.has(s)) { off(); watching.delete(s); }
  for (const s of need) if (!watching.has(s)) watching.set(s, quotes.watch(s));
}

function check(symbol: string): void {
  const q = quotes.get(symbol);
  if (!q) return;
  for (const a of alerts) {
    if (!a.active || a.symbol !== symbol) continue;
    const before = prev.get(a.id);
    prev.set(a.id, q.last);
    if (!triggers(a.cond, a.price, before, q.last)) continue;
    if (a.once) { a.active = false; commit(); } // antes de avisar: un fallo del aviso no debe dejarla activa
    fire(`${describe(symbol).name}: ${COND[a.cond].toLowerCase()} ${price(a.price)}`, `${a.note ? `${a.note}. ` : ''}Precio: ${price(q.last)}`);
  }
}

/** Notificación del sistema. Chrome en Android solo la admite a través de un service worker. */
async function notify(title: string, body: string): Promise<void> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const base = import.meta.env.BASE_URL;
  const options = { body, icon: `${base}icono-192.png` };
  try { new Notification(title, options); return; } catch { /* Android: sigue por el service worker */ }
  try {
    await navigator.serviceWorker.register(`${base}sw.js`);
    await (await navigator.serviceWorker.ready).showNotification(title, options);
  } catch (e) { console.warn('No se pudo mostrar la notificación del sistema:', e); }
}

export function fire(title: string, text: string): void {
  history = [{ at: Date.now(), title, text }, ...history].slice(0, 200);
  save('alertlog', history);
  toast(`${title}. ${text}`, 'info', 10_000);
  void notify(title, text);
  changed.emit();
}

export function addAlert(a: Pick<PriceAlert, 'symbol' | 'cond' | 'price' | 'once'> & { note?: string }): PriceAlert {
  const full: PriceAlert = { note: '', ...a, symbol: normSymbol(a.symbol), id: crypto.randomUUID().slice(0, 8), active: true, created: Date.now() };
  alerts = [full, ...alerts];
  commit();
  check(full.symbol);
  return full;
}

/** alertcondition() y alert(): Vela repite las del historial en cada cálculo, así que solo valen las de la vela en curso. */
export function watchScriptAlerts(cell: ChartCell): void {
  const seen = new Set<string>();
  cell.chart.on('alert', (a) => {
    const [open] = barWindow(Date.now(), cell.timeframe);
    if (a.time < open) return;
    const key = `${a.indicator}|${a.id}|${a.message}|${a.time}`;
    if (seen.has(key)) return;
    seen.add(key);
    fire(`${a.indicator ?? 'Script'}: ${a.title || 'alerta'}`, `${describe(normSymbol(cell.symbol)).name}. ${a.message}`);
  });
}

async function askPermission(): Promise<void> {
  if (!('Notification' in window)) { toast('Este navegador no tiene notificaciones del sistema.', 'error'); return; }
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Notificaciones del sistema activadas.' : 'El navegador no dio permiso; las alertas saldrán solo dentro de la app.', p === 'granted' ? 'success' : 'info');
  changed.emit();
}

export function openAlertDialog(level?: number | null): void {
  const symbol = normSymbol(ws().active.symbol);
  const start = level ?? quotes.get(symbol)?.last;
  const $c = h('select', { name: 'cond' }, ...Object.entries(COND).map(([v, t]) => h('option', { value: v }, t)));
  const $p = h('input', { name: 'price', type: 'number', step: 'any', required: true, value: start ? String(Number(start.toPrecision(8))) : '' });
  const $o = h('select', { name: 'freq' }, h('option', { value: '1' }, 'Una sola vez'), h('option', { value: '0' }, 'Cada vez que ocurra'));
  const $n = h('input', { name: 'note', placeholder: 'Opcional' });
  const submit = (e: Event) => {
    e.preventDefault();
    addAlert({ symbol, cond: $c.value as Cond, price: Number($p.value), once: $o.value === '1', note: $n.value.trim() });
    close();
    toast('Alerta creada. Funciona mientras la app esté abierta.', 'success');
    if ('Notification' in window && Notification.permission === 'default') void askPermission();
  };
  const close = modal(`Alerta en ${describe(symbol).name}`, h('form', { class: 'gl-form', onsubmit: submit },
    h('label', {}, h('span', {}, 'Condición'), $c), h('label', {}, h('span', {}, 'Precio'), $p), h('label', {}, h('span', {}, 'Frecuencia'), $o), h('label', {}, h('span', {}, 'Nota'), $n),
    h('p', { class: 'gl-muted' }, 'Las alertas solo se revisan con la app abierta en el navegador.'), h('button', { class: 'gl-btn primary', type: 'submit' }, 'Crear alerta')));
  $p.focus();
}

const $body = h('div', { class: 'gl-scroll' });
function draw(): void {
  const granted = 'Notification' in window && Notification.permission === 'granted';
  $body.replaceChildren(
    h('p', { class: 'gl-muted pad' }, 'Solo funcionan con la app abierta. Las de scripts salen de alertcondition() y alert() de los indicadores del gráfico.'),
    ...(granted ? [] : [h('button', { class: 'gl-btn pad-x', type: 'button', onclick: () => void askPermission() }, 'Activar notificaciones del sistema')]),
    h('h3', {}, 'Activas y pausadas'),
    ...(alerts.length ? alerts.map((a) => h('div', { class: `gl-alert${a.active ? '' : ' off'}` },
      h('div', { class: 'gl-col' }, h('b', {}, `${describe(a.symbol).name} ${COND[a.cond].toLowerCase()} ${price(a.price)}`), h('small', {}, `${a.once ? 'Una vez' : 'Cada vez'}${a.note ? `, ${a.note}` : ''}`)),
      h('button', { class: 'gl-btn', type: 'button', onclick: () => { a.active = !a.active; prev.delete(a.id); commit(); } }, a.active ? 'Pausar' : 'Activar'),
      iconBtn('close', 'Eliminar alerta', () => { alerts = alerts.filter((x) => x !== a); commit(); }, 14))) : [h('p', { class: 'gl-muted pad' }, 'No hay alertas.')]),
    h('h3', {}, 'Historial'),
    ...(history.length ? history.map((f) => h('div', { class: 'gl-alert' }, h('div', { class: 'gl-col' }, h('b', {}, f.title), h('small', {}, `${when(f.at)}. ${f.text}`)))) : [h('p', { class: 'gl-muted pad' }, 'Todavía no se disparó ninguna.')]),
    ...(history.length ? [h('button', { class: 'gl-btn pad-x', type: 'button', onclick: () => { history = []; save('alertlog', history); changed.emit(); } }, 'Vaciar historial')] : []),
  );
}
export const $alerts = h('section', { class: 'gl-panel', 'aria-label': 'Alertas' },
  h('div', { class: 'gl-panelbar' }, h('button', { class: 'gl-btn primary', type: 'button', onclick: () => openAlertDialog() }, 'Crear alerta')), $body);

export function startAlerts(): void {
  quotes.changed.on(check);
  changed.on(draw);
  sync();
  draw();
}
export const alertHistory = (): Fired[] => history;
