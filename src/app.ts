// Estado compartido de la interfaz: el espacio de trabajo de Vela y la disposición de los paneles propios.
import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { load, save } from './core/boot';
import { Signal } from './core/dom';
import { isThin, krakenName } from './data/kraken';

export interface Ui {
  theme: 'dark' | 'light';
  right: boolean; rightW: number; rightTab: 'lista' | 'alertas' | 'biblioteca';
  bottom: boolean; bottomH: number; bottomTab: 'pine' | 'tester'; bottomMax: boolean;
}
const DEFAULT_UI: Ui = { theme: 'dark', right: true, rightW: 300, rightTab: 'lista', bottom: false, bottomH: 340, bottomTab: 'pine', bottomMax: false };

/** Pantalla de teléfono, también acostado: los paneles se abren a pantalla completa, de a uno. */
export const phone = matchMedia('(max-width: 760px), (max-height: 480px)');

export const ui: Ui = { ...DEFAULT_UI, ...load<Partial<Ui>>('ui', {}) };
export const uiChanged = new Signal();
export function setUi(patch: Partial<Ui>): void {
  if (phone.matches) { if (patch.right) ui.bottom = false; if (patch.bottom) ui.right = false; }
  Object.assign(ui, patch);
  save('ui', ui);
  uiChanged.emit();
}

let workspace: VelaWorkspace | null = null;
export const setWorkspace = (w: VelaWorkspace): void => { workspace = w; };
export function ws(): VelaWorkspace {
  if (!workspace) throw new Error('El espacio de trabajo todavía no existe');
  return workspace;
}
export const toast = (text: string, kind: 'info' | 'success' | 'error' = 'info', ms?: number): void => ws().toast(text, kind, ms);
export const touchState = (): void => ws().context().stateChanged();

/** «PROVEEDOR:TICKER» → «proveedor:TICKER», la clave que usa toda la app. Un símbolo sin proveedor se busca en Vela. */
export function normSymbol(s: string): string {
  const i = s.indexOf(':');
  if (i > 0 && /^(binance|coinbase|hyperliquid|kraken|economics|fx|fx_idc)$/i.test(s.slice(0, i))) return s.slice(0, i).toLowerCase() + s.slice(i);
  const r = ws().chart.data.resolve(s);
  return r ? `${r.provider}:${r.ticker}` : s;
}
export function openSymbol(symbol: string): void { ws().active.setSymbol(symbol); showChart(); }
/** En el teléfono, cierra el panel que tapa el gráfico. */
export function showChart(): void { if (phone.matches) setUi({ right: false, bottom: false }); }

/** Nombre corto y tipo de mercado para mostrar. */
export function describe(symbol: string): { name: string; kind: string; hint: string } {
  const i = symbol.indexOf(':');
  const p = symbol.slice(0, i).toLowerCase();
  const t = symbol.slice(i + 1);
  if (p === 'binance') return /\.P$/i.test(t) ? { name: t, kind: 'PERP', hint: 'Binance, perpetuo' } : { name: t, kind: 'SPOT', hint: 'Binance, spot' };
  if (p === 'coinbase') return { name: t, kind: 'SPOT', hint: 'Coinbase, spot' };
  if (p === 'hyperliquid') {
    if (t.includes(':')) return { name: t.slice(t.indexOf(':') + 1), kind: 'HIP-3', hint: `Hyperliquid, mercado HIP-3 (${t.split(':')[0]})` };
    return /^@|\//.test(t) ? { name: t, kind: 'SPOT', hint: 'Hyperliquid, spot' } : { name: t, kind: 'PERP', hint: 'Hyperliquid, perpetuo' };
  }
  if (p === 'kraken') return { name: krakenName(t), kind: 'FOREX', hint: `Divisas en vivo, Kraken${isThin(t) ? ' (se negocia poco)' : ''}` };
  if (p.startsWith('fx')) return { name: t, kind: 'DIARIO', hint: 'Tipo de cambio oficial, un dato por día' };
  return { name: t, kind: 'MACRO', hint: 'Dato oficial' };
}
