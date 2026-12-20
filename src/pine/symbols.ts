// Nombres de símbolos entre Pine y Vela.
import { isKrakenPair } from '../data/kraken';
//
// PineTS 0.13.1 corta el símbolo de request.security en el segundo «:» y descarta la bolsa:
// "ECONOMICS:EUM2*FX:EURUSD" llega como "EUM2*FX" y "BYBIT:BTCUSDT" como "BTCUSDT". Para no perder
// nada, el relay cambia «:» por «~» en los textos con un prefijo conocido y lo restaura en los
// pedidos que vuelven del worker. El cambio conserva el largo: las columnas de los errores no se mueven.

const MACRO = ['ECONOMICS', 'FX_IDC', 'FX'];
const SERVED = ['BINANCE', 'COINBASE', 'HYPERLIQUID', 'KRAKEN'];
const NOT_SERVED = [
  'TVC', 'CRYPTOCAP', 'CRYPTO', 'INDEX', 'BYBIT', 'OKX', 'BITSTAMP', 'BITFINEX', 'BITGET', 'KUCOIN', 'GEMINI', 'MEXC', 'GATEIO', 'BITMEX', 'DERIBIT', 'HUOBI', 'HTX',
  'NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'CBOE', 'SP', 'DJ', 'FRED', 'OANDA', 'FOREXCOM', 'CAPITALCOM', 'PEPPERSTONE', 'SAXO', 'ICMARKETS', 'FXCM', 'CME', 'CME_MINI', 'COMEX', 'NYMEX', 'CBOT',
  'ICEUS', 'ICEEUR', 'EUREX', 'XETR', 'LSE', 'TSE', 'HKEX', 'SSE', 'SZSE', 'NSE', 'BSE', 'BMV', 'BMFBOVESPA', 'GLASSNODE', 'COINMETRICS', 'INTOTHEBLOCK', 'DEFILLAMA', 'COINGLASS', 'QUANDL',
  'COT', 'USI', 'RUS', 'BLACKBULL', 'EIGHTCAP', 'VANTAGE', 'SKILLING', 'CURRENCYCOM', 'BNC', 'LMAX',
];
const KNOWN = new Set([...MACRO, ...SERVED, ...NOT_SERVED]);
const PREFIX_RE = new RegExp(`\\b(${[...KNOWN].join('|')}):`, 'gi');
const MACRO_RE = /\b(ECONOMICS|FX_IDC|FX):/i;
const MACRO_START = /^(ECONOMICS|FX_IDC|FX):/i;
export const isMacro = (s: string): boolean => MACRO_START.test(s);

export function maskSymbol(s: string): string {
  const out = s.replace(PREFIX_RE, '$1~');
  // Los mercados HIP-3 llevan un segundo «:» (hyperliquid:xyz:GOLD).
  return /^hyperliquid~/i.test(out) ? out.replace(/:/g, '~') : out;
}
export const unmaskSymbol = (s: string): string => s.replace(/~/g, ':');

/** Solo toca los textos entre comillas del código. */
export const maskSource = (code: string): string =>
  code.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (lit) => lit[0] + maskSymbol(lit.slice(1, -1)) + lit[0]);

/** El símbolo del propio gráfico: solo necesitan máscara los macro y los HIP-3. */
export function maskMarket(s: string): string {
  const parts = s.split(':');
  const hip3 = parts.length > 2 || (parts.length === 2 && !KNOWN.has(parts[0].toUpperCase()));
  return MACRO_RE.test(s) || hip3 ? s.replace(/:/g, '~') : s;
}

export type Route = { symbol: string } | { missing: string };
const COINBASE = /^([A-Z0-9]+?)-?(USDT|USDC|USD|EUR|GBP|BTC|ETH)$/;

/** A qué proveedor de Vela va un símbolo pedido por un script. */
export function routeSymbol(requested: string): Route {
  const [plain, ...mods] = unmaskSymbol(requested).split(';');
  const mod = mods.length ? `;${mods.join(';')}` : '';
  const s = plain.trim();
  if (MACRO_RE.test(s)) {
    if ([...s.matchAll(/\b([A-Z_]+):/gi)].some((m) => !MACRO.includes(m[1].toUpperCase()))) return { missing: s };
    return { symbol: (MACRO_START.test(s) ? s : `ECONOMICS:${s}`) + mod };
  }
  const m = /^([A-Za-z_0-9]+):(.+)$/.exec(s);
  if (!m) return { symbol: s + mod };
  const prefix = m[1].toUpperCase();
  const ticker = m[2];
  if (!KNOWN.has(prefix)) return /^[a-z0-9]+$/.test(m[1]) ? { symbol: `hyperliquid:${s}${mod}` } : { missing: s };
  if (NOT_SERVED.includes(prefix) || /[*/+()\s]/.test(ticker)) return { missing: s };
  if (prefix === 'BINANCE') return { symbol: `binance:${ticker.replace(/PERP$/i, '.P')}${mod}` };
  if (prefix === 'KRAKEN') return isKrakenPair(ticker) ? { symbol: `kraken:${ticker.toUpperCase()}${mod}` } : { missing: s }; // solo divisas
  if (prefix === 'COINBASE') {
    const q = COINBASE.exec(ticker.toUpperCase());
    return q ? { symbol: `coinbase:${q[1]}-${q[2]}${mod}` } : { missing: s };
  }
  const coin = ticker.includes(':') ? ticker : ticker.replace(/\.P$/i, '').replace(/(.)(USDC|USD)$/i, '$1');
  return { symbol: `hyperliquid:${coin}${mod}` };
}

/** Prefijos escritos en el código que la app no reconoce: ticker → «PREFIJO:TICKER». */
export function unknownAliases(code: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of code.matchAll(/["']([A-Z][A-Z0-9_]*):([A-Z0-9._!]+)["']/g)) if (!KNOWN.has(m[1])) out.set(m[2], `${m[1]}:${m[2]}`);
  return out;
}
