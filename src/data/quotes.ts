// Precios en vivo para la lista de seguimiento y las alertas.
import { Signal } from '../core/dom';
import { FUTURES_WS, HL_WS, SPOT_WS, hlCoin } from './market';
import { KRAKEN_WS, krakenName } from './kraken';
import { ResilientSocket } from './socket';

export interface Quote { last: number; open: number | null; at: number }
/** Cambio de las últimas 24 h, en %. */
export const changePct = (q: Quote | undefined): number | null => (q?.open ? (q.last / q.open - 1) * 100 : null);

const COINBASE_WS = 'wss://ws-feed.exchange.coinbase.com';

class Quotes {
  readonly changed = new Signal<string>();
  private readonly map = new Map<string, Quote>();
  private readonly wanted = new Map<string, number>();
  private readonly socks = new Map<string, ResilientSocket>();
  private hlTimer: ReturnType<typeof setInterval> | undefined;
  private nextId = 1;

  get(symbol: string): Quote | undefined { return this.map.get(symbol); }

  private set(symbol: string, last: number, open: number | null): void {
    if (!this.wanted.has(symbol) || !(last > 0)) return;
    this.map.set(symbol, { last, open: open ?? this.map.get(symbol)?.open ?? null, at: Date.now() });
    this.changed.emit(symbol);
  }

  /** Pide el precio de un símbolo «proveedor:TICKER». Devuelve la baja. */
  watch(symbol: string): () => void {
    const n = this.wanted.get(symbol) ?? 0;
    this.wanted.set(symbol, n + 1);
    if (!n) this.start(symbol);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const left = (this.wanted.get(symbol) ?? 1) - 1;
      if (left > 0) { this.wanted.set(symbol, left); return; }
      this.wanted.delete(symbol);
      this.stop(symbol);
    };
  }

  private split(symbol: string): [string, string] {
    const i = symbol.indexOf(':');
    return [symbol.slice(0, i).toLowerCase(), symbol.slice(i + 1)];
  }
  private of(provider: string): string[] { return [...this.wanted.keys()].filter((s) => s.toLowerCase().startsWith(`${provider}:`)); }
  private binance(perp: boolean): string[] { return this.of('binance').filter((s) => /\.P$/i.test(s) === perp); }

  private start(symbol: string): void {
    const [p, t] = this.split(symbol);
    if (p === 'binance') {
      const perp = /\.P$/i.test(t);
      // Binance solo manda el mini-ticker cuando hay operaciones: el primer precio se pide por REST.
      void this.binanceRest(symbol);
      const sock = this.binanceSocket(perp);
      sock.send({ method: 'SUBSCRIBE', params: [this.stream(symbol)], id: this.nextId++ });
    } else if (p === 'coinbase') {
      void this.coinbaseRest(symbol);
      this.coinbaseSocket().send({ type: 'subscribe', product_ids: [t.toUpperCase()], channels: ['ticker'] });
    } else if (p === 'kraken') {
      this.krakenSocket().send({ method: 'subscribe', params: { channel: 'ticker', symbol: [krakenName(t)] } });
    } else if (p === 'hyperliquid') {
      void this.hlRest();
      this.hlTimer ??= setInterval(() => void this.hlRest(), 30_000); // la apertura de 24 h solo llega por REST
      const dex = hlCoin(t).includes(':') ? hlCoin(t).split(':')[0] : '';
      this.hlSocket().send({ method: 'subscribe', subscription: { type: 'allMids', ...(dex ? { dex } : {}) } });
    }
  }
  private stop(symbol: string): void {
    const [p, t] = this.split(symbol);
    if (p === 'binance') this.socks.get(/\.P$/i.test(t) ? 'futures' : 'spot')?.send({ method: 'UNSUBSCRIBE', params: [this.stream(symbol)], id: this.nextId++ });
    else if (p === 'coinbase') this.socks.get('coinbase')?.send({ type: 'unsubscribe', product_ids: [t.toUpperCase()], channels: ['ticker'] });
    else if (p === 'kraken') this.socks.get('kraken')?.send({ method: 'unsubscribe', params: { channel: 'ticker', symbol: [krakenName(t)] } });
  }

  private krakenSocket(): ResilientSocket {
    let s = this.socks.get('kraken');
    if (!s) {
      s = new ResilientSocket(KRAKEN_WS, {
        onOpen: (send) => {
          const all = this.of('kraken').map((x) => krakenName(this.split(x)[1]));
          if (all.length) send({ method: 'subscribe', params: { channel: 'ticker', symbol: all } });
        },
        onMessage: (m) => { if (m.channel === 'ticker') for (const d of m.data) this.set(`kraken:${d.symbol.replace('/', '')}`, d.last, d.last - d.change); },
      });
      this.socks.set('kraken', s);
    }
    return s;
  }

  private stream(symbol: string): string { return `${this.split(symbol)[1].replace(/\.P$/i, '').toLowerCase()}@miniTicker`; }

  private binanceSocket(perp: boolean): ResilientSocket {
    const name = perp ? 'futures' : 'spot';
    let s = this.socks.get(name);
    if (!s) {
      s = new ResilientSocket(perp ? FUTURES_WS : SPOT_WS, {
        onOpen: (send, reopened) => {
          const all = this.binance(perp);
          if (all.length) send({ method: 'SUBSCRIBE', params: all.map((x) => this.stream(x)), id: this.nextId++ });
          if (reopened) all.forEach((x) => void this.binanceRest(x));
        },
        onMessage: (m) => { if (m.e === '24hrMiniTicker') this.set(`binance:${m.s}${perp ? '.P' : ''}`, +m.c, +m.o); },
      });
      this.socks.set(name, s);
    }
    return s;
  }
  private async binanceRest(symbol: string): Promise<void> {
    const t = this.split(symbol)[1];
    const perp = /\.P$/i.test(t);
    const url = perp ? `https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=${t.slice(0, -2)}` : `https://api.binance.com/api/v3/ticker/24hr?symbol=${t}&type=MINI`;
    const j = await fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (j) this.set(symbol, +j.lastPrice, +j.openPrice);
  }

  private coinbaseSocket(): ResilientSocket {
    let s = this.socks.get('coinbase');
    if (!s) {
      s = new ResilientSocket(COINBASE_WS, {
        onOpen: (send) => {
          const ids = this.of('coinbase').map((x) => this.split(x)[1].toUpperCase());
          if (ids.length) send({ type: 'subscribe', product_ids: ids, channels: ['ticker'] });
        },
        onMessage: (m) => { if (m.type === 'ticker') this.set(`coinbase:${m.product_id}`, +m.price, +m.open_24h || null); },
      });
      this.socks.set('coinbase', s);
    }
    return s;
  }
  private async coinbaseRest(symbol: string): Promise<void> {
    const j = await fetch(`https://api.exchange.coinbase.com/products/${this.split(symbol)[1]}/stats`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (j) this.set(symbol, +j.last, +j.open || null);
  }

  private hlDexes(): string[] { return [...new Set(this.of('hyperliquid').map((s) => hlCoin(this.split(s)[1])).map((c) => (c.includes(':') ? c.split(':')[0] : '')))]; }
  private hlSocket(): ResilientSocket {
    let s = this.socks.get('hl');
    if (!s) {
      s = new ResilientSocket(HL_WS, {
        onOpen: (send) => { for (const dex of this.hlDexes()) send({ method: 'subscribe', subscription: { type: 'allMids', ...(dex ? { dex } : {}) } }); },
        onMessage: (m) => { if (m.channel === 'allMids') this.hlApply((c) => (m.data.mids[c] ? [+m.data.mids[c], null] : null)); },
      });
      this.socks.set('hl', s);
      const sock = s;
      setInterval(() => sock.send({ method: 'ping' }), 30_000);
    }
    return s;
  }
  private hlApply(get: (coin: string) => [number, number | null] | null): void {
    for (const s of this.of('hyperliquid')) {
      const v = get(hlCoin(this.split(s)[1]));
      if (v) this.set(s, v[0], v[1]);
    }
  }
  private async hlRest(): Promise<void> {
    await Promise.all(this.hlDexes().map(async (dex) => {
      const j = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs', ...(dex ? { dex } : {}) }) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!j) return;
      const byCoin = new Map<string, any>(j[0].universe.map((u: any, i: number) => [u.name, j[1][i]]));
      this.hlApply((c) => { const x = byCoin.get(c); return x ? [+(x.midPx ?? x.markPx), +x.prevDayPx || null] : null; });
    }));
  }
}
export const quotes = new Quotes();
