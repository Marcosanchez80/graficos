// Panel «Editor Pine».
import type { editor as MonacoEditor } from 'monaco-editor';
import { phone, setUi, showChart, toast, ui, uiChanged, ws } from '../app';
import { load, save } from '../core/boot';
import { ask, download, h, modal, pickFile, promptFields } from '../core/dom';
import { aiPrompt, locate, openAdapt } from './adapt';
import { pineLog, resetNotices, stopEngines, type LogLevel } from './engine';
import { NEW_JS, NEW_PINE } from './examples';
import { library, type LibItem } from './library';
import { allowJs, jsAllowed, modeError, MODE_LABEL, pineVersion, type Mode } from './mode';
import { addScript, instances, removeScript, updateScript, type Outcome } from './scripts';

interface Doc { id: string; name: string; mode: Mode; code: string; saved: boolean; libId: string | null }
const newDoc = (mode: Mode): Doc => ({ id: crypto.randomUUID().slice(0, 8), name: mode === 'pine' ? 'Sin título' : 'Sin título (JS)', mode, code: mode === 'pine' ? NEW_PINE : NEW_JS, saved: true, libId: null });

const doc: Doc = load<Doc | null>('draft', null) ?? newDoc('pine');
const OWNER = 'gl';
type Monaco = typeof import('./monaco');
let monacoMod: Monaco | null = null;
let editor: MonacoEditor.IStandaloneCodeEditor | null = null;
let lastError = '';
let running = false;

const $name = h('strong', { class: 'gl-docname' });
const $mode = h('select', { 'aria-label': 'Modo del editor', title: 'Pine Script exige //@version=5 o 6. PineTS es JavaScript.' }, ...(['pine', 'pinets'] as Mode[]).map((m) => h('option', { value: m }, MODE_LABEL[m])));
const $host = h('div', { class: 'gl-monaco' }, h('p', { class: 'gl-muted pad' }, 'Cargando el editor…'));
const $log = h('div', { class: 'gl-console', role: 'log', 'aria-label': 'Consola del editor' });
const btn = (text: string, title: string, fn: () => unknown, cls = '') => h('button', { class: `gl-btn ${cls}`, type: 'button', title, onclick: () => void fn() }, text);
const $run = btn('Ejecutar', 'Ejecutar en el gráfico activo (Ctrl+Enter)', () => run(), 'primary');
const $stop = btn('Detener', 'Detener la ejecución en curso', () => stop());
const $update = btn('Actualizar indicador', 'Aplicar el código a las instancias del gráfico', () => run('update'));
const $remove = btn('Eliminar del gráfico', 'Quitar este script del gráfico', () => {
  const n = removeScript(doc.id);
  log(n ? 'ok' : 'info', n ? 'Se quitó del gráfico.' : 'Este script no está en el gráfico.');
  refresh();
});
const $adapt = btn('Adaptar con IA', 'Copia el código, el error y las instrucciones para pegarlos en un asistente', () =>
  openAdapt(aiPrompt({ code: code(), error: lastError, mode: doc.mode, symbol: ws().active.symbol, timeframe: ws().active.timeframe })), 'warn');

const code = (): string => editor?.getValue() ?? doc.code;

export function log(level: LogLevel, text: string, at?: { line: number; col: number }): void {
  const row = h('div', { class: `gl-log ${level}` }, h('time', {}, new Date().toLocaleTimeString('es-ES')), h('span', {}, text),
    at && h('button', { class: 'gl-link', type: 'button', onclick: () => goTo(at) }, `Ir a la línea ${at.line}`));
  $log.append(row);
  while ($log.childElementCount > 200) $log.firstElementChild!.remove();
  $log.scrollTop = $log.scrollHeight;
}
pineLog.on(({ level, text }) => log(level, text));

function goTo(p: { line: number; col: number }): void {
  editor?.revealLineInCenter(p.line);
  editor?.setPosition({ lineNumber: p.line, column: p.col });
  editor?.focus();
}

function refresh(): void {
  $name.textContent = `${doc.name}${doc.saved ? '' : ' •'}`;
  $name.title = doc.saved ? 'Guardado' : 'Hay cambios sin guardar en la biblioteca (el borrador se guarda solo)';
  $mode.value = doc.mode;
  const on = instancesSafe() > 0;
  $update.disabled = !on || running;
  $remove.disabled = !on;
  $run.disabled = running;
  $stop.disabled = !running;
  $adapt.hidden = !lastError;
}
const instancesSafe = (): number => { try { return instances(doc.id).length; } catch { return 0; } };

let draftTimer: ReturnType<typeof setTimeout> | undefined;
function persistDraft(now = false): void {
  clearTimeout(draftTimer);
  const write = () => save('draft', { ...doc, code: code() });
  if (now) write(); else draftTimer = setTimeout(write, 400);
}
window.addEventListener('pagehide', () => persistDraft(true));

function clearMarks(): void { if (editor && monacoMod) monacoMod.monaco.editor.setModelMarkers(editor.getModel()!, OWNER, []); }

function fail(error: string): void {
  lastError = error;
  const at = locate(code(), error);
  log('error', at && !at.exact ? `${error} (línea ${at.line}, ubicada por el nombre)` : error, at ?? undefined);
  if (at && editor && monacoMod) {
    const { monaco } = monacoMod;
    const model = editor.getModel()!;
    const line = Math.min(at.line, model.getLineCount());
    const word = model.getWordAtPosition({ lineNumber: line, column: Math.min(at.col, model.getLineMaxColumn(line)) });
    const start = at.exact ? word?.startColumn ?? Math.max(1, Math.min(at.col, model.getLineFirstNonWhitespaceColumn(line) || 1)) : at.col;
    const end = at.exact ? word?.endColumn ?? model.getLineMaxColumn(line) : at.col + at.len;
    monaco.editor.setModelMarkers(model, OWNER, [{ severity: monaco.MarkerSeverity.Error, message: error, startLineNumber: line, startColumn: start, endLineNumber: line, endColumn: Math.max(end, start + 1) }]);
    editor.revealLineInCenterIfOutsideViewport(line);
  }
  refresh();
}

async function authorizeJs(src: string): Promise<boolean> {
  if (await jsAllowed(src)) return true;
  const yes = await ask('¿Ejecutar este código JavaScript?',
    'Este script es JavaScript, no Pine Script. Se ejecutará aislado: sin acceso a la red, a esta página ni a tus datos guardados.\nEjecútalo solo si confías en su autor. El permiso vale para este código exacto.', 'Permitir y ejecutar');
  if (yes) await allowJs(src);
  else log('info', 'No se ejecutó: el modo JavaScript necesita tu permiso.');
  return yes;
}

/** `auto`: actualiza si ya está en el gráfico; si no, lo agrega. */
async function run(how: 'auto' | 'add' | 'update' = 'auto'): Promise<void> {
  if (running) return;
  const src = code();
  const { mode, id, name } = doc;
  clearMarks();
  lastError = '';
  const bad = modeError(src, mode);
  if (bad) { log('error', bad); refresh(); return; }
  if (mode === 'pinets' && !(await authorizeJs(src))) return;
  resetNotices(src);
  running = true;
  refresh();
  log('info', `Ejecutando «${name}» en ${ws().active.symbol}, ${ws().active.timeframe}…`);
  const t0 = performance.now();
  let out: Outcome | null = null;
  try {
    if (how !== 'add') out = await updateScript(id, src, mode);
    if (!out) {
      if (how === 'update') log('info', 'Este script no está en el gráfico activo: se agrega.');
      out = await addScript({ doc: id, name, code: src, mode });
    }
  } catch (e) {
    out = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  running = false;
  if (out.ok) {
    const plots = Object.values(out.run?.plots ?? {});
    log('ok', `Listo en ${((performance.now() - t0) / 1000).toFixed(1).replace('.', ',')} s.`);
    if (plots.length && plots.every((v) => v === null || Number.isNaN(v))) log('warn', 'Ningún trazo tiene valor en la última vela (na).');
    if (phone.matches) { showChart(); toast(`«${name}» en el gráfico. Los avisos quedan en la consola de Pine.`, 'success'); }
  } else fail(out.error);
  refresh();
}

async function stop(): Promise<void> {
  const n = stopEngines(doc.mode);
  log('info', n ? 'Ejecución detenida.' : 'No había nada en ejecución.');
  // El proceso es compartido por los scripts de cada gráfico: los demás se vuelven a calcular.
  await new Promise((r) => setTimeout(r, 50));
  for (const c of ws().cells()) if (c.chart.indicators().some((x) => x.source && (x.language ?? 'pine') === doc.mode)) void c.chart.setMarket({ force: true });
}

// ── Documento ─────────────────────────────────────────────────────────────

function setDoc(d: Doc): void {
  Object.assign(doc, d);
  lastError = '';
  if (editor && monacoMod) {
    const old = editor.getModel();
    const model = monacoMod.monaco.editor.createModel(doc.code, doc.mode === 'pine' ? 'pine' : 'javascript');
    editor.setModel(model);
    old?.dispose();
    model.onDidChangeContent(onEdit);
  }
  persistDraft(true);
  refresh();
}
function onEdit(): void {
  doc.code = code();
  if (doc.saved) { doc.saved = false; refresh(); }
  clearMarks();
  persistDraft();
}
async function leaveOk(): Promise<boolean> {
  return doc.saved || ask('Hay cambios sin guardar', `«${doc.name}» tiene cambios que no están en «Mis indicadores». Si sigues, se pierden.`, 'Descartar y seguir', { danger: true });
}

export async function openInEditor(item: LibItem): Promise<void> {
  setUi({ bottom: true, bottomTab: 'pine' });
  await mountEditor();
  if (doc.libId === item.id && !doc.saved) return; // ya está abierto y con cambios
  if (doc.libId !== item.id && !(await leaveOk())) return;
  setDoc({ id: item.id, libId: item.id, name: item.name, mode: item.mode, code: item.code, saved: true });
}

async function saveDoc(): Promise<void> {
  const src = code();
  if (doc.libId && library.get(doc.libId)) library.update(doc.libId, { code: src, mode: doc.mode, name: doc.name });
  else {
    const guess = /\b(?:indicator|strategy)\s*\(\s*(?:title\s*=\s*)?["']([^"']+)["']/.exec(src)?.[1];
    const r = await promptFields('Guardar en «Mis indicadores»', [
      { key: 'name', label: 'Nombre', value: doc.name.startsWith('Sin título') ? guess ?? doc.name : doc.name }, { key: 'category', label: 'Categoría', value: 'Sin categoría' }, { key: 'description', label: 'Descripción' },
    ]);
    if (!r) return;
    const item = library.add({ name: r.name || doc.name, category: r.category || 'Sin categoría', description: r.description, mode: doc.mode, code: src });
    // Las instancias del gráfico conservan su documento: la biblioteca adopta ese identificador.
    library.adopt(item.id, doc.id);
    doc.libId = doc.id;
    doc.name = item.name;
  }
  doc.saved = true;
  persistDraft(true);
  refresh();
  log('ok', `«${doc.name}» guardado en «Mis indicadores».`);
}

async function openDialog(): Promise<void> {
  const list = h('div', { class: 'gl-rows' });
  const q = h('input', { type: 'search', placeholder: 'Buscar script…', 'aria-label': 'Buscar script' });
  const draw = () => list.replaceChildren(...library.all().filter((i) => `${i.name} ${i.category}`.toLowerCase().includes(q.value.toLowerCase())).map((i) =>
    h('button', { class: 'gl-row', type: 'button', onclick: () => { close(); void openInEditor(i); } }, h('b', {}, i.name), h('small', {}, `${i.category}, ${MODE_LABEL[i.mode]}`))));
  q.addEventListener('input', draw);
  draw();
  const close = modal('Abrir script', h('div', {}, q, list));
  q.focus();
}

async function importFile(): Promise<void> {
  const f = await pickFile('.pine,.js,.txt');
  if (!f || !(await leaveOk())) return;
  const text = (await f.text()).replace(/\r\n/g, '\n');
  const mode: Mode = pineVersion(text) !== null || /\.pine$/i.test(f.name) ? 'pine' : 'pinets';
  setDoc({ ...newDoc(mode), name: f.name.replace(/\.(pine|js|txt)$/i, ''), code: text, saved: false });
  log('info', `Importado ${f.name} en modo ${MODE_LABEL[mode]}.`);
}

$mode.addEventListener('change', () => {
  const mode = $mode.value as Mode;
  const untouched = code() === (doc.mode === 'pine' ? NEW_PINE : NEW_JS);
  if (untouched) { setDoc(newDoc(mode)); return; }
  doc.mode = mode;
  doc.saved = false;
  if (editor && monacoMod) monacoMod.monaco.editor.setModelLanguage(editor.getModel()!, mode === 'pine' ? 'pine' : 'javascript');
  const bad = modeError(code(), mode);
  if (bad) log('warn', bad);
  persistDraft();
  refresh();
});

export const $editor = h('div', { class: 'gl-editor' },
  h('div', { class: 'gl-toolbar' },
    $name, $mode, $run, btn('Agregar al gráfico', 'Agregar otra instancia', () => run('add')), $update, $remove, $stop, $adapt,
    h('span', { class: 'gl-spacer' }),
    btn('Pegar', 'Reemplazar el código por lo que hay en el portapapeles', async () => {
      const text = await navigator.clipboard.readText().catch(() => null);
      if (text === null) { log('warn', 'El navegador no dio permiso para leer el portapapeles.'); return; }
      if (!text.trim()) { log('info', 'El portapapeles está vacío.'); return; }
      if (!(await leaveOk())) return;
      setDoc({ ...newDoc(pineVersion(text) !== null ? 'pine' : doc.mode), code: text.replace(/\r\n/g, '\n'), saved: false });
    }),
    btn('Nuevo', 'Script nuevo en el modo actual', async () => { if (await leaveOk()) setDoc(newDoc(doc.mode)); }),
    btn('Abrir', 'Abrir desde «Mis indicadores»', openDialog),
    btn('Guardar', 'Guardar (Ctrl+S)', saveDoc),
    btn('Duplicar', 'Crear una copia', async () => { const c = code(); setDoc({ ...newDoc(doc.mode), name: `${doc.name} (copia)`, code: c, saved: false }); }),
    btn('Renombrar', 'Cambiar el nombre', async () => {
      const r = await promptFields('Renombrar', [{ key: 'name', label: 'Nombre', value: doc.name }]);
      if (!r?.name) return;
      doc.name = r.name;
      if (doc.libId) library.update(doc.libId, { name: r.name });
      persistDraft(true);
      refresh();
    }),
    btn('Importar', 'Abrir un archivo .pine o .js', importFile),
    btn('Exportar', 'Descargar como .pine o .js', () => download(`${doc.name.replace(/[\\/:*?"<>|]+/g, '-')}.${doc.mode === 'pine' ? 'pine' : 'js'}`, code())),
  ),
  h('div', { class: 'gl-editor-body' }, $host, $log),
);

let mounting: Promise<void> | null = null;
export function mountEditor(): Promise<void> {
  return (mounting ??= import('./monaco').then((m) => {
    monacoMod = m;
    const { monaco } = m;
    $host.replaceChildren();
    editor = monaco.editor.create($host, {
      model: monaco.editor.createModel(doc.code, doc.mode === 'pine' ? 'pine' : 'javascript'),
      theme: ui.theme === 'dark' ? 'gl-dark' : 'gl-light', automaticLayout: true, minimap: { enabled: false }, fontSize: 13, tabSize: 4, scrollBeyondLastLine: false, fixedOverflowWidgets: true, accessibilitySupport: 'auto',
    });
    editor.getModel()!.onDidChangeContent(onEdit);
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void run());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void saveDoc());
    uiChanged.on(() => monaco.editor.setTheme(ui.theme === 'dark' ? 'gl-dark' : 'gl-light'));
  }).catch((e) => { mounting = null; $host.replaceChildren(h('p', { class: 'gl-muted pad' }, 'No se pudo cargar el editor. Recarga la página.')); throw e; }));
}
// Los atajos del gráfico no deben reaccionar a lo que se escribe aquí.
$editor.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveDoc(); }
  e.stopPropagation();
});

/** Agrega un script de la biblioteca sin pasar por el editor; si falla, lo abre con el error a la vista. */
export async function addFromLibrary(item: LibItem): Promise<void> {
  if (item.mode === 'pinets' && !(await authorizeJs(item.code))) return;
  resetNotices(item.code);
  const out = await addScript({ doc: item.id, name: item.name, code: item.code, mode: item.mode });
  if (out.ok) { showChart(); toast(`«${item.name}» agregado`, 'success'); refresh(); return; }
  toast(`«${item.name}» no se pudo ejecutar`, 'error');
  await openInEditor(item);
  if (doc.libId === item.id) fail(out.error);
}

/** Para las pruebas y la integración: estado del editor sin tocar el DOM de Monaco. */
export const editorApi = {
  set: async (text: string, mode: Mode) => { await mountEditor(); setDoc({ ...newDoc(mode), code: text, saved: true }); },
  insert: (text: string) => { editor!.focus(); editor!.setValue(text); },
  markers: () => monacoMod!.monaco.editor.getModelMarkers({ owner: OWNER }).map((m) => ({ line: m.startLineNumber, col: m.startColumn, text: m.message })),
  code,
  doc: () => ({ ...doc }),
};
library.changed.on(refresh);
export const refreshEditor = refresh;
