// Historial progresivo: al llegar a la vela más antigua se carga más, hasta 20 000.
import type { ChartCell } from '@luxalgo/vela/workspace';

export const FIRST_BARS = 1500;
export const MAX_BARS = 20_000;

export function progressiveHistory(cell: ChartCell): void {
  const { chart } = cell;
  let oldest = Infinity;
  let loaded = 0;
  let ended = false; // el mercado no tiene más pasado
  let loading = false;
  let of = ''; // mercado al que pertenecen esos datos
  const market = (): string => `${chart.market.symbol}|${chart.market.timeframe}`;

  chart.on('history:complete', (e) => {
    if (e.reason === 'aborted') return;
    // Vela avisa del cambio de mercado después de cargar: se compara el mercado en vez de escuchar ese aviso.
    if (of !== market()) { of = market(); ended = false; loaded = 0; }
    // Pedir más y recibir lo mismo también significa que se acabó.
    if (e.reason === 'genesis' || (loading && e.barsLoaded <= loaded)) ended = true;
    oldest = e.oldestTime;
    loaded = e.barsLoaded;
  });
  chart.on('viewport:changed', async ({ from, to }) => {
    if (loading || ended || of !== market() || !Number.isFinite(oldest) || loaded >= MAX_BARS || chart.replay.state.active) return;
    if (from > oldest + (to - from) * 0.25) return;
    const bars = Math.min(MAX_BARS, Math.max(loaded * 2, loaded + 1500));
    loading = true;
    try {
      await chart.setMarket({ bars, visibleRange: { from, to } });
      await chart.historyComplete();
    } finally { loading = false; }
  });
}
