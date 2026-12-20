// Proveedores ECONOMICS:, FX: y FX_IDC:. Aceptan expresiones con + - * / , paréntesis y números.
import type { OHLCV } from '@luxalgo/vela/plugin';
import { barWindow } from './timeframes';

type Point = [number, number];
export interface MacroSeries { id: string; name: string; source: string; currency: string; approx: string | null; stale: boolean; error: string | null; points: Point[]; to: number }
export interface MacroStatus extends Omit<MacroSeries, 'points'> { last: number | null; from: number; fetchedAt: number | null }

export class MacroError extends Error {}

/** En la versión web las series son archivos del propio sitio; en tu PC las sirve Vite. */
const WEB = import.meta.env.MODE === 'web';
const url = (id: string): string => (WEB ? `${import.meta.env.BASE_URL}macro/${id}.json` : `/api/macro/${id === 'status' ? id : `series/${id}`}`);

const cache = new Map<string, { at: number; p: Promise<MacroSeries> }>();
const problems = new Map<string, string>();
let onProblems: (all: string[]) => void = () => undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

/** Recibe todos los problemas juntos: Vela muestra un solo aviso por vez. */
export function onMacroProblems(fn: (all: string[]) => void): void { onProblems = fn; }
function problem(id: string, text: string): void {
  if (problems.get(id) === text) return;
  problems.set(id, text);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => onProblems([...problems.values()]), 1500);
}

export function series(id: string): Promise<MacroSeries> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.p;
  const p = fetch(url(id)).then(async (r) => {
    const isJson = r.headers.get('content-type')?.includes('json');
    if (WEB && !isJson) throw new MacroError(`No hay una fuente gratuita configurada para ${id}`);
    if (!isJson) throw new MacroError('Los datos macro necesitan el servidor de la app (npm run dev o npm run preview)');
    const j = await r.json();
    if (!r.ok) throw new MacroError(j.error ?? `HTTP ${r.status}`);
    if (j.error) problem(id, `${id}: la fuente falló (${j.error}); se usa la copia guardada`);
    return j as MacroSeries;
  });
  cache.set(id, { at: Date.now(), p });
  p.catch((e) => { cache.delete(id); problem(id, `${id}: ${e.message}`); });
  return p;
}

export const macroStatus = (): Promise<MacroStatus[]> => fetch(url('status')).then((r) => r.json());

// ── Expresiones ───────────────────────────────────────────────────────────

type Node =
  | { k: 'num'; v: number }
  | { k: 'ref'; id: string; legs: { id: string; pow: 1 | -1 }[] }
  | { k: 'op'; op: string; a: Node; b: Node };

const PREFIX = /^(?:(ECONOMICS|FX_IDC|FX):)?([A-Z][A-Z0-9]*)/;

export function parseExpression(text: string, home: 'ECONOMICS' | 'FX'): Node {
  const src = text.toUpperCase().replace(/\s+/g, '');
  let i = 0;
  const fail = (): never => { throw new MacroError(`No se entiende la expresión «${text}»`); };
  const factor = (): Node => {
    if (src[i] === '(') { i++; const n = sum(); if (src[i++] !== ')') fail(); return n; }
    if (src[i] === '-') { i++; return { k: 'op', op: '-', a: { k: 'num', v: 0 }, b: factor() }; }
    const num = /^\d+(\.\d+)?(E[+-]?\d+)?/.exec(src.slice(i));
    if (num) { i += num[0].length; return { k: 'num', v: Number(num[0]) }; }
    const m = PREFIX.exec(src.slice(i));
    if (!m) return fail();
    i += m[0].length;
    const id = m[2];
    const isFx = m[1] ? m[1] !== 'ECONOMICS' : home === 'FX' || (/^[A-Z]{6}$/.test(id) && !/M2$/.test(id));
    if (!isFx) return { k: 'ref', id, legs: [{ id, pow: 1 }] };
    if (!/^[A-Z]{6}$/.test(id)) throw new MacroError(`Par de divisas no reconocido: ${id}`);
    const legs = [{ id: id.slice(0, 3), pow: 1 as const }, { id: id.slice(3), pow: -1 as const }].filter((l) => l.id !== 'USD').map((l) => ({ ...l, id: `FX_${l.id}` }));
    return { k: 'ref', id, legs };
  };
  const chain = (next: () => Node, ops: string) => (): Node => {
    let n = next();
    while (i < src.length && ops.includes(src[i])) { const op = src[i++]; n = { k: 'op', op, a: n, b: next() }; }
    return n;
  };
  const product = chain(factor, '*/');
  const sum: () => Node = chain(product, '+-');
  const out = sum();
  if (i !== src.length) fail();
  return out;
}

function refs(n: Node, out = new Set<string>()): Set<string> {
  if (n.k === 'ref') n.legs.forEach((l) => out.add(l.id));
  else if (n.k === 'op') { refs(n.a, out); refs(n.b, out); }
  return out;
}

/** Último valor con fecha anterior a `before` (cada dato se repite hacia adelante). */
class Cursor {
  private i = 0;
  constructor(private readonly p: Point[]) {}
  at(before: number): number {
    while (this.i < this.p.length && this.p[this.i][0] < before) this.i++;
    return this.i ? this.p[this.i - 1][1] : NaN;
  }
}

function evaluate(n: Node, v: Map<string, number>): number {
  if (n.k === 'num') return n.v;
  if (n.k === 'ref') return n.legs.reduce((acc, l) => acc * v.get(l.id)! ** l.pow, 1);
  const a = evaluate(n.a, v), b = evaluate(n.b, v);
  return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : a / b;
}

const MAX_BARS = 25_000;

export class MacroProvider {
  constructor(private readonly home: 'ECONOMICS' | 'FX', private readonly label: string) {}

  info() {
    return { name: this.home.toLowerCase(), displayName: this.label, supportedTimeframes: ['1', '3', '5', '15', '30', '60', '120', '240', '360', '480', '720', 'D', '4320', 'W', 'M'], capabilities: { search: true } as any };
  }

  async getBars(ticker: string, tf: string, range: { from?: number; to?: number; limit?: number }): Promise<OHLCV[]> {
    const tree = parseExpression(ticker, this.home);
    const ids = [...refs(tree)];
    const loaded = await Promise.all(ids.map(series));
    const now = Date.now();
    const start = Math.max(0, ...loaded.map((s) => s.points[0][0]));
    const to = Math.min(range.to ?? now, now);
    // Aperturas de las velas pedidas, desde la más reciente hacia atrás.
    const opens: [number, number][] = [];
    const max = Math.min(range.limit ?? MAX_BARS, MAX_BARS);
    const floor = Math.max(range.from ?? start, 0);
    for (let w = barWindow(to, tf); opens.length < (range.from !== undefined ? MAX_BARS : max); w = barWindow(w[0] - 1, tf)) {
      if (w[1] <= start || w[0] < floor) break;
      opens.push(w);
    }
    opens.reverse();
    const cur = loaded.map((s) => new Cursor(s.points));
    const out: OHLCV[] = [];
    let prev = NaN;
    for (const [open, end] of opens) {
      const v = evaluate(tree, new Map(ids.map((id, i) => [id, cur[i].at(end)])));
      if (!Number.isFinite(v)) continue;
      const o = Number.isFinite(prev) ? prev : v;
      out.push({ time: open, open: o, high: Math.max(o, v), low: Math.min(o, v), close: v });
      prev = v;
    }
    return range.limit && range.from !== undefined ? out.slice(0, range.limit) : out;
  }

  async listSymbols() {
    const all = await macroStatus().catch(() => [] as MacroStatus[]);
    return this.home === 'ECONOMICS'
      ? all.filter((s) => !s.id.startsWith('FX_')).map((s) => ({ ticker: s.id, description: `${s.name} (${s.source})`, type: 'economic' }))
      : all.filter((s) => s.id.startsWith('FX_')).map((s) => ({ ticker: `${s.id.slice(3)}USD`, description: `${s.id.slice(3)} / USD oficial, un dato por día (${s.source})`, type: 'forex' }));
  }

  async getSymbolInfo(ticker: string) {
    const fx = /^[A-Z]{6}$/i.test(ticker) && this.home === 'FX';
    return {
      ticker, description: ticker, type: fx ? 'forex' : 'economic', timezone: 'Etc/UTC', session: '24x7',
      ohlc: false, volume: false, currency: 'USD', mintick: fx ? 0.00001 : 0.01, pricescale: fx ? 100000 : 100, minmov: 1,
    };
  }
}
