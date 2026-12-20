import './core/boot'; // primero: aplica importaciones y restablecimientos antes de que Vela lea su estado
import './styles.css';
import es from '@luxalgo/vela/locales/es';
import { registerIcon, registerLocale, registerWidgetAction, type ScriptingEngine } from '@luxalgo/vela/plugin';
import { VelaWorkspace, type ChartCell } from '@luxalgo/vela/workspace';
import { describe, normSymbol, phone, setUi, showChart, setWorkspace, toast, ui, uiChanged, ws, type Ui } from './app';
import { APP_NAME, brandWatermark, logoSvg } from './core/brand';
import { h, icon, iconBtn, ICONS, iconSvg, type IconName } from './core/dom';
import { esExtra } from './core/es-extra';
import { formatters } from './core/format';
import { FIRST_BARS, progressiveHistory } from './data/history';
import { KrakenProvider, liveFx } from './data/kraken';
import { MacroProvider, onMacroProblems } from './data/macro';
import { AppBinance, AppCoinbase, AppHyperliquid } from './data/market';
import { feedState, type FeedState } from './data/status';
import { quotes } from './data/quotes';
import { TIMEFRAMES } from './data/timeframes';
import { $editor, editorApi, mountEditor, refreshEditor } from './pine/editor';
import { makeEngine, pineLog } from './pine/engine';
import { library } from './pine/library';
import { watchErrors } from './pine/scripts';
import { $alerts, addAlert, alertHistory, openAlertDialog, startAlerts, watchScriptAlerts } from './ui/alerts';
import { openIndicators } from './ui/indicators';
import { $library } from './ui/library-panel';
import { $replay, startReplayUi, toggleReplay } from './ui/replay';
import { exportBackup, openSettings } from './ui/settings';
import { $tester, startTester } from './ui/tester';
import { $watchlist, addSymbol, countView, favsChanged, isFav, markActive, startWatchlist, toggleFav } from './ui/watchlist';

registerLocale({ ...es, messages: { ...es.messages, ...esExtra } });
for (const name of Object.keys(ICONS) as IconName[]) registerIcon(`gl-${name}`, iconSvg(name, 22));
registerIcon('gl-logo', logoSvg(24));

// ── Estructura ────────────────────────────────────────────────────────────
const $chart = h('main', { id: 'chart' });
const $right = h('aside', { id: 'right' });
const $bottom = h('section', { id: 'bottom', 'aria-label': 'Panel inferior' });
const $gripR = h('div', { class: 'gl-grip v', role: 'separator', 'aria-label': 'Ancho del panel derecho' });
const $gripB = h('div', { class: 'gl-grip h', role: 'separator', 'aria-label': 'Alto del panel inferior' });
const app = document.getElementById('app')!;
app.append(h('div', { id: 'center' }, h('div', { id: 'chartwrap' }, $chart, $replay), $gripB, $bottom), $gripR, $right);

const tabs = <T extends string>(list: [T, string][], cur: () => T, pick: (t: T) => void) => {
  const bar = h('div', { class: 'gl-tabs', role: 'tablist' }, ...list.map(([id, text]) => h('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => pick(id) }, text)));
  const paint = () => bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === cur())));
  uiChanged.on(paint);
  paint();
  return bar;
};
$right.append(
  h('div', { class: 'gl-head' }, tabs<Ui['rightTab']>([['lista', 'Lista'], ['alertas', 'Alertas'], ['biblioteca', 'Mis indicadores']], () => ui.rightTab, (t) => setUi({ rightTab: t })), iconBtn('close', 'Ocultar el panel', () => setUi({ right: false }), 16)),
  $watchlist, $alerts, $library);
$bottom.append(
  h('div', { class: 'gl-head' }, tabs<Ui['bottomTab']>([['pine', 'Editor Pine'], ['tester', 'Probador de estrategias']], () => ui.bottomTab, (t) => setUi({ bottomTab: t })), h('span', { class: 'gl-spacer' }),
    iconBtn('max', 'Maximizar o restaurar', () => setUi({ bottomMax: !ui.bottomMax }), 16), iconBtn('close', 'Ocultar el panel', () => setUi({ bottom: false, bottomMax: false }), 16)),
  $editor, $tester);

// Barra del teléfono: allí Vela no muestra la barra superior, donde están estos botones.
const navBtn = (ic: IconName, text: string, on: () => boolean, run: () => void) => {
  const b = h('button', { type: 'button', onclick: run });
  b.innerHTML = `${iconSvg(ic, 20)}<span>${text}</span>`;
  uiChanged.on(() => b.setAttribute('aria-pressed', String(on())));
  return b;
};
const tab = (t: Ui['rightTab']) => [() => ui.right && ui.rightTab === t, () => (ui.right && ui.rightTab === t ? showChart() : setUi({ right: true, rightTab: t }))] as const;
app.append(h('nav', { id: 'phonebar', 'aria-label': 'Secciones' },
  navBtn('list', 'Lista', ...tab('lista')), navBtn('bell', 'Alertas', ...tab('alertas')), navBtn('book', 'Scripts', ...tab('biblioteca')),
  navBtn('pine', 'Pine', () => ui.bottom, () => (ui.bottom ? showChart() : setUi({ bottom: true, bottomTab: 'pine' }))),
  navBtn('replay', 'Replay', () => false, () => { showChart(); toggleReplay(); }), navBtn('backup', 'Ajustes', () => false, () => openSettings(toggleTheme))));
const onPhone = () => { document.documentElement.classList.toggle('phone', phone.matches); if (phone.matches) showChart(); };
phone.addEventListener('change', onPhone);
onPhone();

function layout(): void {
  document.documentElement.dataset.theme = ui.theme;
  document.documentElement.style.colorScheme = ui.theme;
  $right.hidden = $gripR.hidden = !ui.right;
  $right.style.width = `${ui.rightW}px`;
  $bottom.hidden = !ui.bottom;
  $gripB.hidden = !ui.bottom || ui.bottomMax;
  $bottom.style.height = ui.bottomMax ? '100%' : `${ui.bottomH}px`;
  app.classList.toggle('bottom-max', ui.bottom && ui.bottomMax);
  $watchlist.hidden = ui.rightTab !== 'lista';
  $alerts.hidden = ui.rightTab !== 'alertas';
  $library.hidden = ui.rightTab !== 'biblioteca';
  $editor.hidden = ui.bottomTab !== 'pine';
  $tester.hidden = ui.bottomTab !== 'tester';
  if (ui.bottom && ui.bottomTab === 'pine') void mountEditor();
}
function drag(grip: HTMLElement, move: (e: PointerEvent) => Partial<Ui>): void {
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const on = (ev: PointerEvent) => setUi(move(ev));
    grip.addEventListener('pointermove', on);
    grip.addEventListener('pointerup', () => grip.removeEventListener('pointermove', on), { once: true });
  });
}
drag($gripR, (e) => ({ rightW: Math.round(Math.min(640, Math.max(220, innerWidth - e.clientX))) }));
drag($gripB, (e) => ({ bottomH: Math.round(Math.min(innerHeight - 160, Math.max(140, innerHeight - e.clientY))) }));
uiChanged.on(layout);
layout();

// ── Barra superior ────────────────────────────────────────────────────────
const action = (id: string, label: string, ic: IconName | 'logo', run: () => void, extra: Record<string, unknown> = {}) =>
  registerWidgetAction({ id, target: 'topbar', label, icon: `gl-${ic}`, iconOnly: true, run, ...extra });
const toggleRight = (tab: Ui['rightTab']) => setUi(ui.right && ui.rightTab === tab ? { right: false } : { right: true, rightTab: tab });
const toggleTheme = () => { setUi({ theme: ui.theme === 'dark' ? 'light' : 'dark' }); ws().setTheme(ui.theme); };
action('gl-brand', APP_NAME, 'logo', () => openSettings(toggleTheme), { iconOnly: false });
action('indicators', 'Indicadores', 'fx', () => void openIndicators(), { iconOnly: false });
action('gl-replay', 'Bar Replay', 'replay', () => toggleReplay(), { active: () => !$replay.hidden });
action('gl-pine', 'Editor Pine', 'pine', () => setUi(ui.bottom && ui.bottomTab === 'pine' ? { bottom: false, bottomMax: false } : { bottom: true, bottomTab: 'pine' }), { iconOnly: false, active: () => ui.bottom });
action('gl-list', 'Lista de seguimiento', 'list', () => toggleRight('lista'), { active: () => ui.right && ui.rightTab === 'lista' });
action('gl-alerts', 'Alertas', 'bell', () => toggleRight('alertas'), { active: () => ui.right && ui.rightTab === 'alertas' });
action('gl-library', 'Mis indicadores', 'book', () => toggleRight('biblioteca'), { active: () => ui.right && ui.rightTab === 'biblioteca' });
action('gl-theme', 'Tema oscuro o claro', 'theme', toggleTheme);
action('gl-backup', 'Ajustes y copia de seguridad', 'backup', () => openSettings(toggleTheme));
for (const target of ['context:body', 'context:price-axis'] as const) {
  registerWidgetAction({ id: `gl-alert-${target}`, target, label: 'Crear alerta aquí…', icon: 'gl-bell', order: -90, run: (ctx) => openAlertDialog(ctx.pointer?.paneKind === 'study' ? null : ctx.pointer?.price) });
}
registerWidgetAction({ id: 'gl-watch-add', target: 'context:body', label: 'Agregar a la lista de seguimiento', icon: 'gl-list', order: -85, run: (ctx) => addSymbol(ctx.symbol) });

// ── Espacio de trabajo ────────────────────────────────────────────────────
const workspace = new VelaWorkspace($chart, {
  layout: '1', symbol: 'binance:BTCUSDT', timeframe: '240', bars: FIRST_BARS, timeframes: TIMEFRAMES, live: true,
  theme: ui.theme, locale: 'es', formatters, persist: 'gl.workspace', autofocus: true, watermark: true,
  providers: {
    binance: () => new AppBinance(), coinbase: () => new AppCoinbase(), hyperliquid: () => new AppHyperliquid(), kraken: () => new KrakenProvider(),
    economics: () => new MacroProvider('ECONOMICS', 'Datos macro oficiales'), fx: () => new MacroProvider('FX', 'Divisas'), fx_idc: () => new MacroProvider('FX', 'Divisas'),
  },
  engines: { pine: () => makeEngine('pine') as ScriptingEngine, pinets: () => makeEngine('pinets') as ScriptingEngine },
  topbar: {
    left: ['gl-brand', 'symbol', 'compare', 'timeframes', 'style', 'indicators', 'layout', 'undo-redo', 'gl-replay'],
    right: ['gl-pine', 'gl-list', 'gl-alerts', 'gl-library', 'panels', 'gl-theme', 'gl-backup', 'screenshot', 'fullscreen', 'actions'],
  },
} as ConstructorParameters<typeof VelaWorkspace>[1]);
setWorkspace(workspace);

const STATE_TEXT: Record<FeedState, string> = { live: 'En vivo', delayed: 'Retrasado', offline: 'Sin conexión', loading: 'Conectando…', static: 'Dato oficial' };
const STATE_HINT: Record<FeedState, string> = { live: 'Llegan velas en tiempo real', delayed: 'Hace más de 90 s que no llega una vela', offline: 'Reintentando la conexión', loading: 'Esperando la primera vela en vivo', static: 'Serie oficial, sin transmisión en vivo' };
const pills = new Map<string, HTMLElement>();
const stars = new Map<string, HTMLElement>();
const liveBtns = new Map<string, HTMLElement>();
/** Estrella del gráfico y atajo al mercado en vivo cuando el símbolo es un tipo de cambio oficial. */
function paintCorner(): void {
  for (const c of workspace.cells()) {
    const star = stars.get(c.id), live = liveBtns.get(c.id);
    if (!star || !live) continue;
    const on = isFav(c.symbol);
    const name = describe(normSymbol(c.symbol)).name;
    star.classList.toggle('on', on);
    star.setAttribute('aria-pressed', String(on));
    star.title = on ? `Quitar ${name} de favoritos` : `Agregar ${name} a favoritos`;
    star.setAttribute('aria-label', star.title);
    const to = liveFx(normSymbol(c.symbol));
    live.hidden = !to;
    if (to) live.textContent = `Ver ${describe(to).name} en vivo`;
  }
}
function paintState(): void {
  for (const c of workspace.cells()) {
    const el = pills.get(c.id);
    if (!el) continue;
    const s = feedState(normSymbol(c.symbol));
    if (el.dataset.state === s) continue;
    el.dataset.state = s;
    el.textContent = STATE_TEXT[s];
    el.title = STATE_HINT[s];
  }
}

/** Vela pone una sola marca de atribución para toda la rejilla (abajo a la izquierda); aquí la lleva cada gráfico. */
function attribution(): void {
  const cells = workspace.cells().map((c) => ({ c, r: c.host.getBoundingClientRect() })).filter((x) => x.r.width > 0);
  const left = Math.min(...cells.map((x) => x.r.left));
  const bottom = Math.max(...cells.map((x) => x.r.bottom));
  for (const { c, r } of cells) c.chart.renderer.set('attribution', !(r.left - left < 4 && bottom - r.bottom < 4));
}

const dressed = new WeakSet<ChartCell>();
function dress(cell: ChartCell): void {
  if (dressed.has(cell)) return;
  dressed.add(cell);
  brandWatermark(cell.host);
  const pill = h('span', { class: 'gl-state', role: 'status' });
  const star = h('button', { class: 'gl-star gl-favbtn', type: 'button', onclick: () => {
    const name = describe(normSymbol(cell.symbol)).name;
    toast(toggleFav(cell.symbol) ? `${name} agregado a favoritos` : `${name} quitado de favoritos`, 'success');
  } }, icon('star', 18));
  const live = h('button', { class: 'gl-livebtn', type: 'button', hidden: true, title: 'Este tipo de cambio oficial tiene un solo dato por día', onclick: () => {
    const to = liveFx(normSymbol(cell.symbol));
    if (to) cell.setSymbol(to);
  } });
  cell.host.append(h('div', { class: 'gl-corner' }, star, pill, live));
  stars.set(cell.id, star);
  liveBtns.set(cell.id, live);
  // Cuenta como visto si el gráfico sigue abierto 5 s después.
  let counted = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const visit = () => {
    const s = cell.symbol;
    if (s === counted) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (pills.has(cell.id) && cell.symbol === s && s !== counted) { counted = s; countView(s); } }, 5000);
  };
  visit();
  cell.chart.on('market:changed', visit);
  pills.set(cell.id, pill);
  progressiveHistory(cell);
  watchErrors(cell);
  watchScriptAlerts(cell);
  cell.chart.on('market:changed', () => { markActive(); paintState(); paintCorner(); refreshEditor(); });
  for (const ev of ['indicator:added', 'indicator:removed'] as const) cell.chart.on(ev, () => refreshEditor());
  cell.chart.on('data:unresolved', (e) => toast(`Ninguna fuente tiene el símbolo ${e.symbol}`, 'error'));
}
workspace.cells().forEach(dress);
workspace.on('cell:created', ({ id }) => { const c = workspace.cell(id); if (c) { dress(c); paintCorner(); } });
workspace.on('layout:changed', () => requestAnimationFrame(attribution));
requestAnimationFrame(attribution);
workspace.on('cell:active', () => { markActive(); refreshEditor(); });
uiChanged.on(() => workspace.refreshActions());
setInterval(paintState, 1000);

onMacroProblems((all) => {
  const text = `Datos macro con problemas: ${all.join('; ')}`;
  toast(text, 'error', 12_000);
  pineLog.emit({ level: 'warn', text });
});
startWatchlist();
favsChanged.on(paintCorner);
paintCorner();
startAlerts();
startReplayUi();
startTester();

const splash = document.getElementById('splash');
const hideSplash = () => splash?.remove();
void workspace.chart.ready().then(hideSplash);
setTimeout(hideSplash, 12_000); // sin red, la app igual se usa

// Acceso para las pruebas automáticas y la consola del navegador.
Object.assign(window, { velero: { ws: workspace, editor: editorApi, quotes, library, addAlert, alertHistory, exportBackup, feedState, normSymbol } });
