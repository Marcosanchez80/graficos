import type { OHLCV } from '@luxalgo/vela/plugin';

export const DAY = 86_400_000;
export const THREE_DAYS = 3 * DAY;

/** Las 15 temporalidades de la app, en los códigos de Vela (minutos, D, W, M). */
export const TIMEFRAMES = ['1', '3', '5', '15', '30', '60', '120', '240', '360', '480', '720', 'D', '4320', 'W', 'M'];
export const TF_3D = '4320';

export const is3D = (tf: string): boolean => /^(4320|3D)$/i.test(tf);

/** Binance abre cada vela 3D en un día que cae en 1 módulo 3 contando desde el epoch. */
export const open3D = (t: number): number => Math.floor((t - DAY) / THREE_DAYS) * THREE_DAYS + DAY;

export function fold3D(daily: OHLCV[]): OHLCV[] {
  const out: OHLCV[] = [];
  for (const b of daily) {
    const time = open3D(b.time);
    const cur = out.at(-1);
    if (cur && cur.time === time) {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      if (b.volume !== undefined) cur.volume = (cur.volume ?? 0) + b.volume;
    } else out.push({ time, open: b.open, high: b.high, low: b.low, close: b.close, ...(b.volume !== undefined ? { volume: b.volume } : {}) });
  }
  return out;
}

/** Minutos de una temporalidad fija; NaN para W y M, que siguen el calendario. */
export function tfMinutes(tf: string): number {
  if (/^\d+$/.test(tf)) return Number(tf);
  const m = /^(\d*)([SDWM])$/i.exec(tf);
  if (!m) return NaN;
  const n = Number(m[1] || 1);
  return m[2].toUpperCase() === 'D' ? n * 1440 : m[2].toUpperCase() === 'S' ? n / 60 : NaN;
}

/** Apertura de la vela que contiene `t` y apertura de la siguiente. */
export function barWindow(t: number, tf: string): [number, number] {
  if (is3D(tf)) { const o = open3D(t); return [o, o + THREE_DAYS]; }
  const unit = /^(\d*)([WM])$/.exec(tf);
  if (unit) {
    const n = Number(unit[1] || 1);
    if (unit[2] === 'W') {
      const span = 7 * n * DAY; // el epoch fue jueves: +4 días lleva al lunes
      const o = Math.floor((t - 4 * DAY) / span) * span + 4 * DAY;
      return [o, o + span];
    }
    const d = new Date(t);
    const m = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const start = m - (((m % n) + n) % n);
    return [Date.UTC(Math.floor(start / 12), start % 12, 1), Date.UTC(Math.floor((start + n) / 12), (start + n) % 12, 1)];
  }
  const ms = tfMinutes(tf) * 60_000;
  if (!(ms > 0)) throw new Error(`Temporalidad no reconocida: ${tf}`);
  const o = Math.floor(t / ms) * ms;
  return [o, o + ms];
}
