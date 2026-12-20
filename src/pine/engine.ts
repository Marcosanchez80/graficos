// Motor Pine con un relay entre PineWorkerEngine y el worker oficial.
import { PineWorkerEngine } from '@luxalgo/vela-pinets';
import { Signal } from '../core/dom';
import { series } from '../data/macro';
import { library } from './library';
import { jsAllowed, modeError, type Mode } from './mode';
import { isMacro, maskMarket, maskSource, maskSymbol, routeSymbol, unknownAliases, unmaskSymbol } from './symbols';
import { spawnOfficial, spawnSandboxed, type WorkerLike } from './worker';

export type LogLevel = 'info' | 'warn' | 'error' | 'ok';
/** Mensajes para la consola del editor. */
export const pineLog = new Signal<{ level: LogLevel; text: string }>();

/** Símbolos ya avisados: un script en el gráfico se recalcula solo y no debe repetir el aviso. */
const told = new Set<string>();
/** Al ejecutar un script desde el editor, los avisos de sus símbolos vuelven a salir. */
export function resetNotices(source: string): void {
  const s = source.toUpperCase();
  for (const id of told) if (s.includes(id.toUpperCase().split(':').pop()!)) told.delete(id);
}

/** Junta lo que llegue seguido y lo emite una vez. */
function batch(ms: number, flush: (all: string[]) => void): (id: string, text?: string) => void {
  const set = new Set<string>();
  let t: ReturnType<typeof setTimeout> | undefined;
  return (id, text = id) => {
    if (told.has(id)) return;
    told.add(id);
    set.add(text);
    clearTimeout(t);
    t = setTimeout(() => { const all = [...set]; set.clear(); flush(all); }, ms);
  };
}
const reportMissing = batch(1500, (all) => pineLog.emit({ level: 'warn', text:
  `Faltan datos: ${all.join(', ')}. La app no tiene esos datos; el script recibe na y lo que dependa de ellos no se dibuja.` }));
const reportApprox = batch(1200, (all) => pineLog.emit({ level: 'info', text: `Datos macro aproximados: ${all.sort().join('; ')}.` }));

function noteMacro(symbol: string): void {
  for (const m of symbol.toUpperCase().matchAll(/\b([A-Z]{2}M2)\b/g)) {
    series(m[1]).then((s) => {
      if (!s.approx) return;
      const old = Date.now() - s.to > 300 * 86_400_000 ? ` (último dato: ${new Date(s.to).toISOString().slice(0, 7)}, se repite hacia adelante)` : '';
      reportApprox(s.id, `${s.id}: ${s.approx}${old}`);
    }).catch(() => undefined);
  }
}

const maskInputs = (o: Record<string, unknown> | undefined): Record<string, unknown> | undefined =>
  o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? maskSymbol(v) : v]));
const unmaskText = (v: unknown): unknown => (typeof v === 'string' && /\b[A-Z_]+~[A-Z]/i.test(v) ? unmaskSymbol(v) : v);

function maskMarketInfo(m: any): any {
  const fix = (v: unknown) => (typeof v === 'string' ? maskMarket(v) : v);
  const info = m.symbolInfo && { ...m.symbolInfo, tickerid: fix(m.symbolInfo.tickerid), main_tickerid: fix(m.symbolInfo.main_tickerid) };
  return { ...m, symbol: fix(m.symbol), ...(info ? { symbolInfo: info } : {}) };
}

class Relay implements WorkerLike {
  private inner: WorkerLike | null = null;
  private queue: unknown[] = [];
  private listener: (e: { data: unknown }) => void = () => undefined;
  private dead = false;
  private readonly preparing = new Set<number>();
  private readonly running = new Set<number>();
  private readonly fetches = new Map<number, string>();
  private readonly aliases = new Map<string, string>();

  constructor(readonly mode: Mode) {
    (mode === 'pine' ? spawnOfficial() : spawnSandboxed()).then((w) => {
      if (this.dead) { w.terminate(); return; }
      this.inner = w;
      w.addEventListener('message', (e) => this.fromWorker(e.data));
      this.queue.forEach((m) => w.postMessage(m));
      this.queue = [];
    }).catch((e) => pineLog.emit({ level: 'error', text: String(e?.message ?? e) }));
  }

  get busy(): boolean { return !this.dead && (this.preparing.size > 0 || this.running.size > 0); }
  get alive(): boolean { return !this.dead; }

  addEventListener(_t: 'message', fn: (e: { data: unknown }) => void): void { this.listener = fn; }
  private toEngine(data: unknown): void { this.listener({ data }); }
  private toWorker(m: unknown): void { if (this.inner) this.inner.postMessage(m); else this.queue.push(m); }

  postMessage(message: unknown): void {
    const m = message as any;
    switch (m.kind) {
      case 'prepare':
        void this.prepare(m);
        return;
      case 'execute': {
        this.running.add(m.sessionId);
        const token = { ...m.prepared.token, source: maskSource(m.prepared.token.source) };
        this.toWorker({ ...m, market: maskMarketInfo(m.market), prepared: { ...m.prepared, token }, inputs: maskInputs(m.inputs) });
        return;
      }
      case 'update':
        this.running.add(m.sessionId);
        this.toWorker({ ...m, inputs: maskInputs(m.inputs) });
        return;
      case 'stop':
        this.running.delete(m.sessionId);
        this.toWorker(m);
        return;
      case 'fetchSeriesResult': {
        const asked = this.fetches.get(m.reqId);
        this.fetches.delete(m.reqId);
        if (asked && (m.error || !m.bars?.length)) {
          reportMissing(this.aliases.get(asked) ?? asked);
          this.toWorker({ kind: 'fetchSeriesResult', reqId: m.reqId, bars: [] });
          return;
        }
        this.toWorker(m);
        return;
      }
      default:
        this.toWorker(m);
    }
  }

  /** Última barrera: ningún código entra al motor equivocado ni corre JavaScript sin permiso, venga de donde venga. */
  private async prepare(m: any): Promise<void> {
    this.preparing.add(m.reqId);
    const bad = modeError(m.source, this.mode)
      ?? (this.mode === 'pinets' && !(await jsAllowed(m.source)) ? 'Este script es JavaScript y no tiene permiso para ejecutarse. Ábrelo en el editor y autorízalo al ejecutar.' : null);
    if (this.dead) return;
    if (bad) {
      this.preparing.delete(m.reqId);
      queueMicrotask(() => this.toEngine({ kind: 'prepared', reqId: m.reqId, error: bad }));
      return;
    }
    for (const [k, v] of unknownAliases(m.source)) this.aliases.set(k, v);
    // PineTS 0.13.1 devuelve na sin error en estas funciones: sin aviso, el panel queda vacío sin explicación.
    for (const f of String(m.source).replace(/\/\/.*$/gm, '').matchAll(/\brequest\.(economic|financial|earnings|dividends|splits|seed|quandl|currency_rate)\b/g)) {
      reportMissing(f[0], `${f[0]}(), que PineTS no implementa`);
    }
    this.toWorker({ ...m, source: maskSource(m.source) });
  }

  private fromWorker(message: unknown): void {
    const m = message as any;
    switch (m.kind) {
      case 'prepared':
        this.preparing.delete(m.reqId);
        if (m.prepared?.inputs) m.prepared.inputs = m.prepared.inputs.map((i: any) => ({ ...i, defval: unmaskText(i.defval) }));
        break;
      case 'model': case 'done': case 'error':
        this.running.delete(m.sessionId);
        break;
      case 'fetchSeries': {
        const r = routeSymbol(m.symbol);
        if ('missing' in r) {
          reportMissing(r.missing);
          this.toWorker({ kind: 'fetchSeriesResult', reqId: m.reqId, bars: [] });
          return;
        }
        this.fetches.set(m.reqId, r.symbol);
        if (isMacro(r.symbol)) noteMacro(r.symbol);
        this.toEngine({ ...m, symbol: r.symbol });
        return;
      }
      case 'gl-crash':
        pineLog.emit({ level: 'error', text: `El proceso aislado falló: ${m.message}` });
        return;
    }
    this.toEngine(m);
  }

  terminate(): void {
    this.dead = true;
    this.inner?.terminate();
    // Nadie responderá ya lo pendiente: se cierra con un error claro en vez de dejarlo colgado.
    for (const reqId of this.preparing) this.toEngine({ kind: 'prepared', reqId, error: 'Ejecución detenida' });
    for (const sessionId of this.running) this.toEngine({ kind: 'error', sessionId, message: 'Ejecución detenida' });
    this.preparing.clear();
    this.running.clear();
  }
}

interface Entry { mode: Mode; engine: PineWorkerEngine; relay: Relay | null }
const engines: Entry[] = [];

export function makeEngine(mode: Mode): PineWorkerEngine {
  const entry = { mode, relay: null } as unknown as Entry;
  entry.engine = new PineWorkerEngine({
    createWorker: () => (entry.relay = new Relay(mode)),
    // `import usuario/libreria/version` se busca por ese nombre exacto en «Mis indicadores».
    importResolver: (path: string) => library.all().find((i) => i.name === path)?.code ?? null,
  });
  engines.push(entry);
  return entry.engine;
}

/** Mata los procesos vivos del modo dado (por defecto, solo los que siguen trabajando). Devuelve cuántos detuvo. */
export function stopEngines(mode: Mode, onlyBusy = false): number {
  let n = 0;
  for (const e of engines) {
    if (e.mode !== mode || !e.relay?.alive || (onlyBusy && !e.relay.busy)) continue;
    e.engine.terminate();
    n++;
  }
  return n;
}
export const busy = (mode: Mode): boolean => engines.some((e) => e.mode === mode && !!e.relay?.busy);
