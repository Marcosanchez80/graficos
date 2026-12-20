// Estado visible de cada mercado: En vivo, Retrasado (90 s sin velas) o Sin conexión.
export type FeedState = 'live' | 'delayed' | 'offline' | 'loading' | 'static';

interface Feed { lastData: number; since: number; connected: boolean | null }
const feeds = new Map<string, Feed>();
export const STALE_MS = 90_000;

const key = (provider: string, ticker: string) => `${provider}:${ticker}`.toUpperCase();
function feed(provider: string, ticker: string): Feed {
  const k = key(provider, ticker);
  let f = feeds.get(k);
  if (!f) feeds.set(k, (f = { lastData: 0, since: Date.now(), connected: null }));
  return f;
}

export function feedStarted(provider: string, ticker: string): void {
  const f = feed(provider, ticker);
  f.since = Date.now();
  f.lastData = 0;
  f.connected = null;
}
export function feedData(provider: string, ticker: string): void { feed(provider, ticker).lastData = Date.now(); }
export function feedConnected(provider: string, ticker: string, up: boolean): void { feed(provider, ticker).connected = up; }

export function feedState(symbol: string, now = Date.now()): FeedState {
  if (/^(ECONOMICS|FX|FX_IDC):/i.test(symbol)) return 'static';
  if (!navigator.onLine) return 'offline';
  const f = feeds.get(symbol.toUpperCase());
  if (!f) return 'loading';
  if (f.connected === false) return 'offline';
  const last = f.lastData || f.since;
  if (now - last > STALE_MS) return 'delayed';
  return f.lastData ? 'live' : 'loading';
}
