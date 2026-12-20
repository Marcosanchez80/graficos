// Los scripts del usuario sobre el gráfico: agregar, actualizar, quitar y guardar por celda.
import { registerStatePersistence, type CellStateContext } from '@luxalgo/vela/plugin';
import type { ChartCell, WorkspaceScriptRun } from '@luxalgo/vela/workspace';
import { touchState, ws } from '../app';
import { pineLog } from './engine';
import type { Mode } from './mode';

type Entry = Parameters<CellStateContext['addIndicator']>[0];
export type Outcome = { ok: true; run: WorkspaceScriptRun | null } | { ok: false; error: string };

const ID = /^gl:([^:]+):/;
export const docOf = (id: string): string | null => ID.exec(id)?.[1] ?? null;
const TIMEOUT = 90_000;

/** Últimos parámetros conocidos: mientras un script se prepara, su lista de inputs todavía está vacía. */
const known = new Map<string, Pick<Entry, 'inputs' | 'props'>>();

// Vela no guarda los indicadores agregados desde fuera de su catálogo: se guardan aquí, con la celda.
registerStatePersistence({
  key: 'gl.scripts',
  scope: 'cell',
  serialize: (ctx) => ctx.chart.indicators().filter((h) => ID.test(h.id)).map((h): Entry => {
    if (h.inputs.length || h.props.length) known.set(h.id, { inputs: h.inputValues(), props: h.propValues() });
    return { id: h.id, name: titleOf(h), script: h.source ?? '', language: h.language ?? 'pine', hidden: !h.visible, ...known.get(h.id) };
  }),
  restore(payload, ctx) {
    if (!Array.isArray(payload)) return;
    for (const e of payload as Entry[]) {
      if (typeof e?.script !== 'string' || typeof e.id !== 'string' || ctx.chart.indicators().some((h) => h.id === e.id)) continue;
      known.set(e.id, { inputs: e.inputs, props: e.props });
      ctx.addIndicator(e);
    }
  },
});

/** Scripts cuya ejecución espera el editor: su error lo muestra él, con la línea. */
const awaited = new Set<string>();
/** Título declarado en el código: el de la instancia no se actualiza en Vela 0.11.3. */
export const titleOf = (h: { title: string; source?: string }): string => /\b(?:indicator|strategy)\s*\(\s*(?:title\s*=\s*)?(["'])(.+?)\1/.exec(h.source ?? '')?.[2] ?? h.title;

/** Espera la primera ejecución del script `id`, o su error. */
function firstRun(cell: ChartCell, id: string): { done: Promise<Outcome>; cancel: () => void } {
  awaited.add(id);
  let finish!: (o: Outcome) => void;
  const done = new Promise<Outcome>((r) => { finish = r; });
  const offs = [
    ws().on('script:run', (run) => { if (run.id === id) finish({ ok: true, run }); }),
    cell.chart.on('indicator:error', (e) => { if (e.id === id) finish({ ok: false, error: e.error.message }); }),
  ];
  const t = setTimeout(() => finish({ ok: false, error: `El script no terminó en ${TIMEOUT / 1000} segundos. Puedes detenerlo con el botón Detener.` }), TIMEOUT);
  const cancel = () => { awaited.delete(id); clearTimeout(t); offs.forEach((f) => f()); };
  void done.then(cancel);
  return { done, cancel };
}

export function instances(doc: string, cell: ChartCell = ws().active) {
  return cell.chart.indicators().filter((h) => docOf(h.id) === doc);
}

export async function addScript(o: { doc: string; name: string; code: string; mode: Mode }, cell: ChartCell = ws().active): Promise<Outcome> {
  const id = `gl:${o.doc}:${crypto.randomUUID().slice(0, 6)}`;
  const wait = firstRun(cell, id);
  cell.addExternalIndicator({ id, name: o.name, script: o.code, language: o.mode });
  const out = await wait.done;
  if (!out.ok) cell.history.silently(() => cell.chart.indicators().find((h) => h.id === id)?.remove());
  touchState();
  return out;
}

export async function updateScript(doc: string, code: string, mode: Mode, cell: ChartCell = ws().active): Promise<Outcome | null> {
  const all = instances(doc, cell).filter((h) => (h.language ?? 'pine') === mode);
  if (!all.length) return null;
  let last: Outcome = { ok: true, run: null };
  for (const h of all) {
    const wait = firstRun(cell, h.id);
    const r = await h.updateCode(code);
    if (!r.ok) { wait.cancel(); last = { ok: false, error: r.error?.message ?? 'No se pudo actualizar' }; break; }
    last = await wait.done;
    if (!last.ok) break;
  }
  touchState();
  return last;
}

export function removeScript(doc: string, cell: ChartCell = ws().active): number {
  const all = instances(doc, cell);
  all.forEach((h) => h.remove());
  touchState();
  return all.length;
}

/** Errores de scripts que ya estaban en el gráfico (al cambiar de símbolo, al recargar…). */
export function watchErrors(cell: ChartCell): void {
  cell.chart.on('indicator:error', ({ id, error }) => {
    const h = cell.chart.indicators().find((x) => x.id === id);
    if (ID.test(id) && !awaited.has(id)) pineLog.emit({ level: 'error', text: `${h ? titleOf(h) : 'Script'}: ${error.message}` });
  });
  cell.chart.on('warning', (w) => pineLog.emit({ level: 'warn', text: w.message }));
}
