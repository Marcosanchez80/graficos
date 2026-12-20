// Ajustes: tema, copia de seguridad, datos macro y créditos.
import { toast, ws } from '../app';
import { ownKeys, PREFIX, scheduleReset, scheduleRestore } from '../core/boot';
import { APP_NAME } from '../core/brand';
import { ask, download, h, modal, pickFile } from '../core/dom';
import { macroStatus } from '../data/macro';

const FORMAT = 'grafico-local-copia';

export function exportBackup(): { format: string; version: number; date: string; data: Record<string, string> } {
  // Vela guarda su estado con retraso: se toma el actual, no el último escrito.
  localStorage.setItem(`${PREFIX}workspace`, JSON.stringify(ws().getState()));
  return { format: FORMAT, version: 1, date: new Date().toISOString(), data: Object.fromEntries(ownKeys().map((k) => [k, localStorage.getItem(k)!])) };
}
async function importBackup(): Promise<void> {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  let j: { format?: string; date?: string; data?: Record<string, string> };
  try { j = JSON.parse(await f.text()); } catch { toast('El archivo no es un JSON válido.', 'error'); return; }
  if (j.format !== FORMAT || typeof j.data !== 'object' || !j.data) { toast('El archivo no es una copia de esta app.', 'error'); return; }
  if (await ask('Importar copia', `Se reemplaza todo lo guardado en esta app por la copia del ${j.date ? new Date(j.date).toLocaleString('es-ES') : 'archivo'}. La página se recarga.`, 'Reemplazar y recargar', { danger: true })) scheduleRestore(j.data);
}

export function openSettings(toggleTheme: () => void): void {
  const $macro = h('div', { class: 'gl-tablewrap' }, h('p', { class: 'gl-muted' }, 'Consultando…'));
  void macroStatus().then((all) => {
    const bad = all.filter((s) => s.error);
    const ready = all.filter((s) => s.fetchedAt);
    $macro.replaceChildren(h('p', {}, `${ready.length} de ${all.length} series descargadas. Las demás se descargan cuando un script las pide.`),
      ...(bad.length ? [h('p', { class: 'gl-warn' }, `Con fallo: ${bad.map((b) => `${b.id} (${b.error})`).join(', ')}`)] : []),
      h('table', { class: 'gl-table' }, h('thead', {}, h('tr', {}, ...['Serie', 'Fuente', 'Último dato', 'Nota'].map((t) => h('th', {}, t)))),
        h('tbody', {}, ...ready.filter((s) => !s.id.startsWith('FX_')).map((s) => h('tr', {}, h('td', {}, s.id), h('td', {}, s.source), h('td', {}, new Date(s.to).toISOString().slice(0, 7)), h('td', {}, s.approx ?? ''))))));
  }).catch(() => $macro.replaceChildren(h('p', { class: 'gl-warn' }, 'El servidor de datos macro no responde. Inicia la app con INICIAR.bat o npm run dev.')));
  const B = (text: string, fn: () => unknown, cls = '') => h('button', { class: `gl-btn ${cls}`, type: 'button', onclick: () => void fn() }, text);
  modal('Ajustes', h('div', { class: 'gl-settings' },
    h('h3', {}, 'Apariencia'), h('div', { class: 'gl-line' }, B('Cambiar entre tema oscuro y claro', toggleTheme), B('Configuración del gráfico', () => { close(); ws().chart.renderer.openSettings(); })),
    h('h3', {}, 'Copia de seguridad'), h('p', { class: 'gl-muted' }, `Todo se guarda en este navegador, en ${location.origin}, y no se comparte con nadie. Si borras los datos del navegador, se pierde: exporta una copia. Úsala también para pasar tus datos a otro equipo.`),
    h('div', { class: 'gl-line' }, B('Exportar copia', () => download(`copia-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportBackup()), 'application/json'), 'primary'), B('Importar copia', importBackup),
      B('Restablecer todo', async () => { if (await ask('Restablecer todo', 'Se borran indicadores, dibujos, listas, alertas y scripts guardados en esta app. No se puede deshacer; exporta una copia antes.', 'Borrar y recargar', { danger: true })) scheduleReset(); }, 'danger')),
    h('h3', {}, 'Datos macro oficiales'), $macro,
    h('h3', {}, 'Créditos y licencias'),
    h('p', {}, `${APP_NAME} es un proyecto personal con licencia AGPL-3.0-only. Motor gráfico: Vela ${__VELA_VERSION__} de LuxAlgo (Apache-2.0). Pine Script: PineTS ${__PINETS_VERSION__} y vela-pinets ${__VELA_PINETS_VERSION__} (AGPL-3.0). Editor: Monaco (MIT). No está afiliado a TradingView.`),
    import.meta.env.VITE_SOURCE_URL ? h('p', {}, h('a', { href: import.meta.env.VITE_SOURCE_URL, target: '_blank', rel: 'noopener' }, 'Código fuente de esta versión')) : null,
  ), { wide: true });
  function close(): void { document.querySelector<HTMLDialogElement>('dialog.gl-dialog')?.close(); }
}
