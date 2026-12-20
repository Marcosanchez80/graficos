// Divisas en vivo: pares entre monedas oficiales que se negocian en Kraken. API pública, sin clave.
// Kraken entrega como máximo las últimas 720 velas de cada intervalo: no hay más historial que ese.
import type { OHLCV } from '@luxalgo/vela/plugin';
import { streamCandles, tracked, type OnBar, type Range } from './market';
import { barWindow } from './timeframes';

export const KRAKEN_WS = 'wss://ws.kraken.com/v2';
/** Ticker → si se negocia poco: muchas velas cortas salen planas. */
const PAIRS: Record<string, boolean> = {
  EURUSD: false, GBPUSD: false, USDCAD: false, AUDUSD: false, USDCHF: false, EURCHF: false, EURGBP: false,
  USDJPY: true, EURJPY: true, AUDJPY: true, EURCAD: true, EURAUD: true,
};
export const isKrakenPair = (ticker: string): boolean => ticker.toUpperCase() in PAIRS;
export const isThin = (ticker: string): boolean => PAIRS[ticker.toUpperCase()] ?? false;
/** «EURUSD» → «EUR/USD», como lo nombra su WebSocket. */
export const krakenName = (ticker: string): string => `${ticker.slice(0, 3)}/${ticker.slice(3)}`.toUpperCase();

/** Intervalo de Kraken con el que se arma cada temporalidad. */
const BASE: Record<string, number> = { '1': 1, '3': 1, '5': 5, '15': 15, '30': 30, '60': 60, '120': 60, '240': 240, '360': 60, '480': 240, '720': 240 };
const baseOf = (tf: string): number => BASE[tf] ?? 1440;
const codeOf = (minutes: number): string => (minutes === 1440 ? 'D' : String(minutes));
const isNative = (tf: string): boolean => tf === codeOf(baseOf(tf)) || tf === '1D';

function fold(bars: OHLCV[], tf: string): OHLCV[] {
  const out: OHLCV[] = [];
  for (const b of bars) {
    const [time] = barWindow(b.time, tf);
    const cur = out.at(-1);
    if (cur?.time === time) {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume = (cur.volume ?? 0) + (b.volume ?? 0);
    } else out.push({ ...b, time });
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const recent = new Map<string, { at: number; p: Promise<OHLCV[]> }>();
/** Las últimas 720 velas. El mismo pedido repetido en 2 s se comparte: Kraken limita los pedidos por segundo. */
function candles(ticker: string, interval: number): Promise<OHLCV[]> {
  const key = `${ticker}|${interval}`;
  const hit = recent.get(key);
  if (hit && Date.now() - hit.at < 2000) return hit.p;
  const p = (async () => {
    for (let i = 0; ; i++) {
      const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${ticker}&interval=${interval}`);
      const j = r.ok ? await r.json() : { error: [`HTTP ${r.status}`] };
      if (!j.error?.length) {
        const rows = Object.entries(j.result).find(([k]) => k !== 'last')?.[1] as [number, string, string, string, string, string, string][];
        return rows.map((k) => ({ time: k[0] * 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[6] }));
      }
      if (i >= 3 || !/limit|many|HTTP 5|HTTP 429/i.test(j.error[0])) throw new Error(`Kraken: ${j.error[0]}`);
      await sleep(1500 * (i + 1));
    }
  })();
  recent.set(key, { at: Date.now(), p });
  p.catch(() => recent.delete(key));
  return p;
}

export class KrakenProvider {
  info() {
    return { name: 'kraken', displayName: 'Divisas en vivo (Kraken)', supportedTimeframes: ['1', '3', '5', '15', '30', '60', '120', '240', '360', '480', '720', 'D', '4320', 'W', 'M'], capabilities: { search: true } as any };
  }

  async getBars(ticker: string, tf: string, range: Range): Promise<OHLCV[]> {
    if (!isKrakenPair(ticker)) return [];
    let out = await candles(ticker.toUpperCase(), baseOf(tf));
    if (!isNative(tf)) {
      const first = out[0]?.time;
      out = fold(out, tf);
      if (out.length > 1 && out[0].time !== first) out = out.slice(1); // la primera quedaría a medias
    }
    out = out.filter((b) => (range.from === undefined || b.time >= range.from) && (range.to === undefined || b.time <= range.to));
    if (!range.limit || out.length <= range.limit) return out;
    return range.from !== undefined ? out.slice(0, range.limit) : out.slice(-range.limit);
  }

  subscribe(ticker: string, tf: string, onBar: OnBar): () => void {
    const cb = tracked('kraken', ticker, onBar);
    if (isNative(tf)) return this.stream(ticker, tf, cb);
    const base = codeOf(baseOf(tf));
    let parts: OHLCV[] | null = null; // velas menores del tramo en curso
    let waiting: OHLCV[] = [];
    let stopped = false;
    const add = (b: OHLCV) => {
      const [start] = barWindow(b.time, tf);
      parts = [...parts!.filter((x) => x.time >= start && x.time !== b.time), b].sort((x, y) => x.time - y.time);
      const bar = fold(parts, tf).at(-1);
      if (bar && !stopped) cb(bar);
    };
    const seed = async () => {
      for (let i = 0; !parts && !stopped; i++) {
        try {
          parts = await this.getBars(ticker, base, { from: barWindow(Date.now(), tf)[0] });
          waiting.forEach(add);
          waiting = [];
        } catch { await sleep(Math.min(30_000, 2000 * 2 ** i)); }
      }
    };
    void seed();
    const off = this.stream(ticker, base, (b) => { if (parts) add(b); else waiting.push(b); });
    return () => { stopped = true; off(); };
  }

  private stream(ticker: string, tf: string, onBar: OnBar): () => void {
    const params = { channel: 'ohlc', symbol: [krakenName(ticker)], interval: baseOf(tf), snapshot: false };
    return streamCandles({
      name: 'kraken', ticker, tf, base: this, onBar, url: KRAKEN_WS, ping: { method: 'ping' },
      onOpen: (send) => send({ method: 'subscribe', params }),
      parse: (m) => {
        const k = m.channel === 'ohlc' ? m.data?.at(-1) : null;
        return k ? { time: Date.parse(k.interval_begin), open: +k.open, high: +k.high, low: +k.low, close: +k.close, volume: +k.volume } : null;
      },
    });
  }

  async listSymbols() {
    return Object.entries(PAIRS).map(([ticker, thin]) => ({ ticker, description: `${krakenName(ticker)} en vivo${thin ? ' (se negocia poco)' : ''}`, type: 'forex' }));
  }

  async getSymbolInfo(ticker: string) {
    const jpy = /JPY$/i.test(ticker);
    return {
      ticker, description: `${krakenName(ticker)} en Kraken`, type: 'forex', timezone: 'Etc/UTC', session: '24x7', ohlc: true, volume: true,
      currency: ticker.slice(3).toUpperCase(), mintick: jpy ? 0.001 : 0.00001, pricescale: jpy ? 1000 : 100000, minmov: 1,
    };
  }
}

/** Mercado con velas en vivo equivalente a un tipo de cambio oficial («fx:CADUSD» → USDCAD de Kraken). */
export function liveFx(symbol: string): string | null {
  const m = /^(?:FX|FX_IDC):([A-Z]{3})([A-Z]{3})$/i.exec(symbol);
  if (!m) return null;
  const [a, b] = [m[1].toUpperCase(), m[2].toUpperCase()];
  const other = a === 'USD' ? b : b === 'USD' ? a : '';
  if (other === 'JPY') return 'hyperliquid:xyz:JPY'; // en Kraken el yen casi no se negocia
  for (const t of [a + b, b + a]) if (isKrakenPair(t)) return `kraken:${t}`;
  return ['MXN', 'BRL', 'TRY', 'ZAR', 'COP'].includes(other) ? `binance:USDT${other}` : null;
}
