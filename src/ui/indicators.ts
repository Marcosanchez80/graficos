// Catálogo de indicadores con buscador por nombre y siglas, categorías y favoritos.
import type { NativeIndicatorInfo } from '@luxalgo/vela/plugin';
import { touchState, ws } from '../app';
import { load, save } from '../core/boot';
import { h, icon, modal } from '../core/dom';
import { addFromLibrary } from '../pine/editor';
import { library } from '../pine/library';
import { MODE_LABEL } from '../pine/mode';
import { titleOf } from '../pine/scripts';

const C = { media: 'Medias', banda: 'Bandas y canales', osc: 'Osciladores', tend: 'Tendencia', vol: 'Volatilidad', vlm: 'Volumen', otro: 'Otros' };
/** tipo de Vela → [categoría, siglas y nombres alternativos]. Lo que no esté aquí sale en «Otros». */
const META: Record<string, [string, string]> = {
  'moving-average': [C.media, 'MA SMA EMA WMA RMA HMA ALMA VWMA DEMA TEMA KAMA LSMA McGinley'], sma: [C.media, 'SMA MA'], ema: [C.media, 'EMA'], rma: [C.media, 'RMA SMMA Wilder'], zlema: [C.media, 'ZLEMA'],
  vidya: [C.media, 'VIDYA'], lsma: [C.media, 'LSMA regresión lineal'], 'guppy-multiple-moving-average': [C.media, 'GMMA Guppy'], 'ma-envelope': [C.banda, 'MAE ENV envolvente'],
  'bollinger-bands': [C.banda, 'BB Bollinger'], 'percent-b': [C.banda, '%B BBP'], bandwidth: [C.banda, 'BBW'], 'keltner-channels': [C.banda, 'KC Keltner'], 'donchian-channels': [C.banda, 'DC Donchian'],
  'moving-average-channel': [C.banda, 'MAC'], 'standard-error-bands': [C.banda, 'SEB'],
  supertrend: [C.tend, 'ST SuperTrend'], 'chandelier-exit': [C.tend, 'CE'], 'chande-kroll-stop': [C.tend, 'CKS'], 'williams-alligator': [C.tend, 'WA caimán'], 'parabolic-sar': [C.tend, 'PSAR SAR'], 'ichimoku-cloud': [C.tend, 'ICH Kinko Hyo'],
  aroon: [C.tend, 'AROON'], 'average-directional-index': [C.tend, 'ADX DMI'], 'vortex-indicator': [C.tend, 'VI'], 'trend-strength-index': [C.tend, 'TSI'], 'chop-zone': [C.tend, 'CZ'], 'linear-regression-slope': [C.tend, 'LRS'], 'majority-rule': [C.tend, 'MR'], zigzag: [C.tend, 'ZZ'],
  'pivot-points': [C.tend, 'PP pivotes'], '52-week-high-low': [C.tend, '52W'], 'williams-fractal': [C.tend, 'WF fractales'], vwap: [C.vlm, 'VWAP'],
  rsi: [C.osc, 'RSI fuerza relativa'], stochastic: [C.osc, 'STOCH estocástico'], 'stochastic-rsi': [C.osc, 'SRSI StochRSI'], macd: [C.osc, 'MACD'], ppo: [C.osc, 'PPO'], 'awesome-oscillator': [C.osc, 'AO'], 'accelerator-oscillator': [C.osc, 'AC'], 'gator-oscillator': [C.osc, 'GATOR'],
  'commodity-channel-index': [C.osc, 'CCI'], 'williams-percent-r': [C.osc, '%R WPR'], 'chande-momentum-oscillator': [C.osc, 'CMO'], 'connors-rsi': [C.osc, 'CRSI'], 'fisher-transform': [C.osc, 'FT'], trix: [C.osc, 'TRIX'], 'true-strength-index': [C.osc, 'TSI'], 'smi-ergodic': [C.osc, 'SMI SMIIO'],
  'schaff-trend-cycle': [C.osc, 'STC'], 'know-sure-thing': [C.osc, 'KST'], 'coppock-curve': [C.osc, 'CC'], 'detrended-price-oscillator': [C.osc, 'DPO'], 'rate-of-change': [C.osc, 'ROC'], 'ultimate-oscillator': [C.osc, 'UO'], 'relative-vigor-index': [C.osc, 'RVGI'], 'relative-volatility-index': [C.osc, 'RVI'],
  'balance-of-power': [C.osc, 'BOP'], 'elder-ray': [C.osc, 'ERI'], 'ttm-squeeze': [C.osc, 'TTM'], momentum: [C.osc, 'MOM'], 'accumulative-swing-index': [C.osc, 'ASI'], 'rank-correlation-index': [C.osc, 'RCI'],
  'average-true-range': [C.vol, 'ATR'], 'historical-volatility': [C.vol, 'HV'], 'volatility-ohlc': [C.vol, ''], 'volatility-close-to-close': [C.vol, ''], 'volatility-zero-trend': [C.vol, ''], 'volatility-index': [C.vol, 'VSTOP'], 'chaikin-volatility': [C.vol, 'CHV'], 'mass-index': [C.vol, 'MI'],
  'standard-deviation': [C.vol, 'SD StDev'], 'standard-error': [C.vol, 'SE'], 'ulcer-index': [C.vol, 'UI'], 'choppiness-index': [C.vol, 'CHOP'],
  volume: [C.vlm, 'VOL'], vpvr: [C.vlm, 'VPVR perfil'], 'on-balance-volume': [C.vlm, 'OBV'], 'net-volume': [C.vlm, 'NV'], 'accumulation-distribution': [C.vlm, 'ADL AD'], 'chaikin-money-flow': [C.vlm, 'CMF'], 'chaikin-oscillator': [C.vlm, 'CO CHO'], 'ease-of-movement': [C.vlm, 'EOM'], 'force-index': [C.vlm, 'EFI'],
  'klinger-oscillator': [C.vlm, 'KVO'], 'money-flow-index': [C.vlm, 'MFI'], 'negative-volume-index': [C.vlm, 'NVI'], 'positive-volume-index': [C.vlm, 'PVI'], 'price-volume-trend': [C.vlm, 'PVT'], 'volume-oscillator': [C.vlm, 'VO'], pvo: [C.vlm, 'PVO'], 'volume-flow-indicator': [C.vlm, 'VFI'], 'intraday-intensity': [C.vlm, 'III'],
};

/** Medias que en Vela son un tipo dentro de «Media móvil»: se ofrecen ya configuradas. */
const PRESETS: [string, string][] = [
  ['WMA', 'Media móvil ponderada'], ['HMA', 'Media móvil de Hull'], ['VWMA', 'Media móvil ponderada por volumen'], ['DEMA', 'Media móvil exponencial doble'],
  ['TEMA', 'Media móvil exponencial triple'], ['ALMA', 'Media móvil de Arnaud Legoux'], ['KAMA', 'Media móvil adaptativa de Kaufman'],
];

interface Row { key: string; name: string; tags: string; category: string; supported: boolean; add: () => void; sub?: string }
const MINE = 'Mis indicadores';
const FAV = 'Favoritos';
const ALL = 'Todos';
const ON = 'En el gráfico';

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function rows(): Promise<Row[]> {
  const cell = ws().active;
  const native: NativeIndicatorInfo[] = await cell.chart.availableNativeIndicators();
  const out = native.filter((i) => i.type !== 'compare').map((i): Row => ({
    key: i.type, name: i.title, tags: META[i.type]?.[1] ?? '', category: META[i.type]?.[0] ?? C.otro, supported: i.supported,
    add: () => { ws().active.addNative(i.type); },
  }));
  for (const [t, name] of PRESETS) out.push({ key: `ma:${t}`, name: `${name} (${t})`, tags: t, category: C.media, supported: true, add: () => { ws().active.addNative('moving-average', { inputs: { maType: t } }); } });
  for (const i of library.all()) out.push({ key: `lib:${i.id}`, name: i.name, tags: i.category, category: MINE, sub: MODE_LABEL[i.mode], supported: true, add: () => void addFromLibrary(i) });
  return out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function openIndicators(): Promise<void> {
  let cat = ALL;
  const favs = new Set(load<string[]>('indfav', []));
  const all = await rows();
  const q = h('input', { type: 'search', placeholder: 'Buscar por nombre o siglas (RSI, MACD, VWAP…)', 'aria-label': 'Buscar indicador', class: 'gl-search' });
  const $cats = h('nav', { class: 'gl-cats', 'aria-label': 'Categorías' });
  const $list = h('div', { class: 'gl-rows' });
  const $count = h('p', { class: 'gl-muted', role: 'status' });

  const star = (key: string) => {
    const b = h('button', { class: `gl-star${favs.has(key) ? ' on' : ''}`, type: 'button', title: 'Favorito', 'aria-label': 'Favorito', 'aria-pressed': String(favs.has(key)) }, icon('star', 16));
    b.addEventListener('click', () => { if (!favs.delete(key)) favs.add(key); save('indfav', [...favs]); draw(); });
    return b;
  };
  const onChart = () => ws().chart.indicators().map((i) => h('div', { class: 'gl-row flat' },
    h('b', {}, titleOf(i)),
    h('span', { class: 'gl-spacer' }),
    h('button', { class: 'gl-btn', type: 'button', onclick: () => { close(); ws().chart.renderer.openIndicatorSettings(i.id); } }, 'Configurar'),
    h('button', { class: 'gl-btn', type: 'button', onclick: () => { i.setVisible(!i.visible); touchState(); draw(); } }, i.visible ? 'Ocultar' : 'Mostrar'),
    h('button', { class: 'gl-btn danger', type: 'button', onclick: () => { i.remove(); touchState(); draw(); } }, 'Quitar')));

  function draw(): void {
    const cats = [ALL, FAV, ON, MINE, ...Object.values(C)];
    $cats.replaceChildren(...cats.map((c) => h('button', { type: 'button', 'aria-current': c === cat ? 'true' : undefined, onclick: () => { cat = c; draw(); } }, c)));
    if (cat === ON) {
      const list = onChart();
      $list.replaceChildren(...list);
      $count.textContent = list.length ? `${list.length} en el gráfico activo` : 'El gráfico activo no tiene indicadores.';
      return;
    }
    const t = fold(q.value.trim());
    const hit = all.filter((r) => (cat === ALL || (cat === FAV ? favs.has(r.key) : r.category === cat)) && (!t || fold(`${r.name} ${r.tags} ${r.key}`).includes(t)));
    // Las siglas exactas van primero: «RSI» no debe quedar debajo de «Connors RSI».
    const rank = (r: Row) => (t && fold(r.tags).split(' ')[0] === t ? 0 : t && fold(r.tags).split(' ').includes(t) ? 1 : 2);
    hit.sort((a, b) => rank(a) - rank(b) || Number(favs.has(b.key)) - Number(favs.has(a.key)));
    $list.replaceChildren(...hit.map((r) => h('div', { class: 'gl-row flat' }, star(r.key),
      h('button', { class: 'gl-add', type: 'button', disabled: !r.supported, title: r.supported ? 'Agregar al gráfico' : 'No disponible para este símbolo', onclick: () => { r.add(); touchState(); $count.textContent = `«${r.name}» agregado al gráfico.`; } },
        h('b', {}, r.name), h('small', {}, [r.tags.split(' ').slice(0, 3).join(' '), r.sub ?? r.category].filter(Boolean).join(' · '))))));
    $count.textContent = hit.length ? `${hit.length} indicadores. Pulsa uno para agregarlo; puedes agregar varias copias.` : 'Nada coincide con la búsqueda.';
  }
  q.addEventListener('input', () => { if (cat === ON) cat = ALL; draw(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } if (e.key === 'Enter') $list.querySelector<HTMLButtonElement>('.gl-add')?.click(); });
  const close = modal('Indicadores', h('div', { class: 'gl-indicators' }, q, h('div', { class: 'gl-split' }, $cats, h('div', { class: 'gl-col' }, $count, $list))), { wide: true });
  draw();
  q.focus();
}
