// Envoltorios de los proveedores de Vela: 3D, WebSocket propio con espera creciente y estado de conexión.
import type { OHLCV } from '@luxalgo/vela/plugin';
import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';
import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import { ResilientSocket } from './socket';
import { feedConnected, feedData, feedStarted } from './status';
import { fold3D, is3D, open3D, THREE_DAYS, DAY } from './timeframes';

export type Range = { from?: number; to?: number; limit?: number; session?: string };
export type OnBar = (bar: OHLCV) => void;
type Source = { getBars(ticker: string, tf: string, range: Range): Promise<OHLCV[]> };
type Base = Source & {
  subscribe(ticker: string, tf: string, onBar: OnBar): () => void;
};

const INTERVALS: Record<string, string> = {
  '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '120': '2h', '240': '4h', '360': '6h', '480': '8h', '720': '12h',
  D: '1d', '1D': '1d', W: '1w', '1W': '1w', M: '1M', '1M': '1M',
};
const HL_INTERVALS: Record<string, string> = Object.fromEntries(Object.entries(INTERVALS).filter(([, v]) => v !== '6h'));

/** Sin mensajes en este lapso se pregunta por REST: un par tranquilo no parece caído. */
const QUIET_MS = 25_000;

async function bars3D(base: Base, ticker: string, range: Range): Promise<OHLCV[]> {
  const daily = await base.getBars(ticker, 'D', {
    ...range,
    ...(range.from !== undefined ? { from: open3D(range.from) } : {}),
    ...(range.to !== undefined ? { to: open3D(range.to) + THREE_DAYS - 1 } : {}),
    ...(range.limit !== undefined ? { limit: range.limit * 3 + 3 } : {}),
  });
  let out = fold3D(daily);
  // La primera vela puede estar a medias si el recorte diario no cayó en su apertura.
  if (range.from === undefined && out.length > 1 && daily[0].time !== out[0].time && daily.length >= (range.limit ?? 0) * 3) out = out.slice(1);
  if (range.from !== undefined) out = out.filter((b) => b.time >= open3D(range.from!));
  return range.limit !== undefined && out.length > range.limit ? (range.from !== undefined ? out.slice(0, range.limit) : out.slice(-range.limit)) : out;
}

/** Vela 3D en vivo: la formación se arma con los días de su tramo. */
function live3D(base: Base, subscribe: Base['subscribe'], ticker: string, onBar: OnBar): () => void {
  let days: OHLCV[] = [];
  let stopped = false;
  let pending: OHLCV | null = null;
  let ready = false;
  const emit = (d: OHLCV) => {
    const start = open3D(d.time);
    days = [...days.filter((x) => x.time >= start && x.time !== d.time), d].sort((a, b) => a.time - b.time);
    const [bar] = fold3D(days);
    if (bar) onBar(bar);
  };
  void base.getBars(ticker, 'D', { from: open3D(Date.now()), to: Date.now() + DAY }).then((b) => {
    if (stopped || !b.length) return;
    days = b;
    ready = true;
    emit(pending ?? b.at(-1)!);
  });
  const off = subscribe(ticker, 'D', (d) => { if (ready) emit(d); else pending = d; });
  return () => { stopped = true; off(); };
}

export function tracked(name: string, ticker: string, onBar: OnBar): OnBar {
  feedStarted(name, ticker);
  return (b) => { feedData(name, ticker); onBar(b); };
}

/** Transmite velas por un socket propio y, si calla, completa por REST. */
export function streamCandles(o: {
  name: string; ticker: string; tf: string; url: string; base: Source; onBar: OnBar;
  onOpen?: (send: (m: unknown) => void) => void; parse: (m: any) => OHLCV | null; ping?: unknown;
}): () => void {
  let last = 0;
  let newest = 0;
  let stopped = false;
  let asking = false;
  const push = (b: OHLCV) => {
    if (stopped || b.time < newest) return;
    newest = b.time;
    last = Date.now();
    o.onBar(b);
  };
  const ask = async () => {
    if (asking || stopped) return;
    asking = true;
    try {
      const bars = await o.base.getBars(o.ticker, o.tf, newest ? { from: newest } : { limit: 2 });
      bars.forEach(push);
    } finally { asking = false; }
  };
  const sock = new ResilientSocket(o.url, {
    onOpen: (send, reopened) => { o.onOpen?.(send); if (reopened) void ask(); },
    onMessage: (m) => { const b = o.parse(m); if (b) push(b); },
    onState: (up) => feedConnected(o.name, o.ticker, up),
  });
  const timer = setInterval(() => {
    if (o.ping) sock.send(o.ping);
    if (Date.now() - last > QUIET_MS) void ask();
  }, QUIET_MS);
  return () => { stopped = true; clearInterval(timer); sock.close(); };
}

export const SPOT_WS = 'wss://stream.binance.com:9443/ws';
/** Vela 0.11.3 abre /ws, por donde Binance ya no envía datos de futuros; /market/ws sí los envía. */
export const FUTURES_WS = 'wss://fstream.binance.com/market/ws';

export class AppBinance extends BinanceProvider {
  private readonly base: Base = { getBars: (t, f, r) => super.getBars(t, f, r), subscribe: (t, f, cb) => this.stream(t, f, cb) };

  override getBars(ticker: string, tf: string, range: Range): Promise<OHLCV[]> {
    return is3D(tf) ? bars3D(this.base, ticker, range) : super.getBars(ticker, tf, range);
  }
  override subscribe(ticker: string, tf: string, onBar: OnBar): () => void {
    const cb = tracked('binance', ticker, onBar);
    return is3D(tf) ? live3D(this.base, this.base.subscribe, ticker, cb) : this.stream(ticker, tf, cb);
  }
  private stream(ticker: string, tf: string, onBar: OnBar): () => void {
    const interval = INTERVALS[tf];
    if (!interval) return super.subscribe(ticker, tf, onBar);
    const perp = /\.P$/i.test(ticker);
    const api = ticker.replace(/\.P$/i, '').toLowerCase();
    return streamCandles({
      name: 'binance', ticker, tf, base: this.base, onBar,
      url: `${perp ? FUTURES_WS : SPOT_WS}/${api}@kline_${interval}`,
      parse: (m) => m.k ? { time: +m.k.t, open: +m.k.o, high: +m.k.h, low: +m.k.l, close: +m.k.c, volume: +m.k.v } : null,
    });
  }
}

/** Coinbase y Hyperliquid escriben el mismo contrato; solo cambia cómo se transmite. */
export class AppHyperliquid extends HyperliquidProvider {
  private readonly base: Base = { getBars: (t, f, r) => super.getBars(t, f, r), subscribe: (t, f, cb) => this.stream(t, f, cb) };

  override getBars(ticker: string, tf: string, range: Range): Promise<OHLCV[]> {
    return is3D(tf) ? bars3D(this.base, ticker, range) : super.getBars(ticker, tf, range);
  }
  override subscribe(ticker: string, tf: string, onBar: OnBar): () => void {
    const cb = tracked('hyperliquid', ticker, onBar);
    return is3D(tf) ? live3D(this.base, this.base.subscribe, ticker, cb) : this.stream(ticker, tf, cb);
  }
  private stream(ticker: string, tf: string, onBar: OnBar): () => void {
    const interval = HL_INTERVALS[tf];
    if (!interval) return super.subscribe(ticker, tf, onBar); // 6h se arma con velas menores, por consulta
    const sub = { type: 'candle', coin: hlCoin(ticker), interval };
    return streamCandles({
      name: 'hyperliquid', ticker, tf, base: this.base, onBar, url: HL_WS, ping: { method: 'ping' },
      onOpen: (send) => send({ method: 'subscribe', subscription: sub }),
      parse: (m) => m.channel === 'candle' && m.data?.i === interval
        ? { time: +m.data.t, open: +m.data.o, high: +m.data.h, low: +m.data.l, close: +m.data.c, volume: +m.data.v } : null,
    });
  }
}
export const HL_WS = 'wss://api.hyperliquid.xyz/ws';

/** «XYZ:GOLD» → «xyz:GOLD»: el dex va en minúsculas. Los demás símbolos quedan como están. */
export function hlCoin(ticker: string): string {
  const i = ticker.indexOf(':');
  if (i > 0) return `${ticker.slice(0, i).toLowerCase()}:${ticker.slice(i + 1)}`;
  return ticker;
}

export class AppCoinbase extends CoinbaseProvider {
  private readonly base: Base = { getBars: (t, f, r) => super.getBars(t, f, r), subscribe: (t, f, cb) => super.subscribe(t, f, cb) };

  override getBars(ticker: string, tf: string, range: Range): Promise<OHLCV[]> {
    return is3D(tf) ? bars3D(this.base, ticker, range) : super.getBars(ticker, tf, range);
  }
  override subscribe(ticker: string, tf: string, onBar: OnBar): () => void {
    const cb = tracked('coinbase', ticker, onBar);
    return is3D(tf) ? live3D(this.base, this.base.subscribe, ticker, cb) : super.subscribe(ticker, tf, cb);
  }
}
