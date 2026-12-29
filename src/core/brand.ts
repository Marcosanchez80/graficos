// Identidad propia de la app: tres velas japonesas que forman un velero.
export const APP_NAME = 'Fábrica de Traders - Gráficos';

const SHAPES =
  '<path d="M14 2v4M14 20v4M8 9v3M8 20v3M20 11v2M20 19v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
  '<rect x="11.5" y="6" width="5" height="14" rx="1.2" fill="currentColor"/>' +
  '<rect x="6" y="12" width="4" height="8" rx="1.2" fill="currentColor" opacity=".6"/>' +
  '<rect x="18" y="13" width="4" height="6" rx="1.2" fill="currentColor" opacity=".6"/>' +
  '<path d="M4 26c3.300 4 16.700 4 20 0" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>';

export const logoSvg = (size: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 32" width="${size * 0.875}" height="${size}" aria-hidden="true">${SHAPES}</svg>`;

/** Pone el logo sobre el nombre del símbolo, dentro de la marca de agua de Vela (sale también en la captura PNG). */
export function brandWatermark(cellHost: HTMLElement): void {
  const add = () => {
    const mark = cellHost.querySelector<HTMLElement>('.vela-watermark');
    if (!mark || mark.querySelector('.gl-mark')) return;
    const t = document.createElement('template');
    t.innerHTML = `<svg class="gl-mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 32" width="84" height="96" style="margin-bottom:8px;flex:none">${SHAPES}</svg>`;
    mark.prepend(t.content);
  };
  add();
  // Vela rehace la marca al recrear el gráfico de la celda.
  new MutationObserver(add).observe(cellHost, { childList: true, subtree: true });
}
