import type { VelaFormatters } from '@luxalgo/vela/plugin';

const oneDecimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

/** Escala larga del español: «B» es billón (10¹²) y «M» es millón. */
export const compactBig = (v: number): string =>
  Math.abs(v) >= 1e12 ? `${oneDecimal.format(v / 1e12)} B` : `${oneDecimal.format(v / 1e6)} M`;

const AXIS = new Set(['priceAxis', 'crosshair', 'lastPrice']);
const big = (v: number, surface: string): string => (AXIS.has(surface) ? compactBig(v) : full.format(v));

/** Valores enormes: compactos en el eje y con todas las cifras en la leyenda. Lo demás, como lo hace Vela. */
export const formatters: Partial<VelaFormatters> = {
  price: (v, ctx) => (ctx.mode === 'price' && Math.abs(v) >= 1e9 ? big(v, ctx.surface) : ctx.fallback()),
  compact: (v, ctx) => (Math.abs(v) >= 1e9 ? big(v, ctx.surface) : ctx.fallback()),
};

export function price(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return compactBig(v);
  const d = a === 0 || a >= 1000 ? 2 : a >= 1 ? 4 : Math.min(10, 3 - Math.floor(Math.log10(a)));
  return v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: d });
}
export const num = (v: number | null | undefined, d = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: d, minimumFractionDigits: d });
export const when = (t: number): string => new Date(t).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
