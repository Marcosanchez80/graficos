// Series oficiales, gratuitas y sin claves. Cada punto es [inicio del período UTC en ms, valor en unidades de la moneda].
import { getJson, getText } from './http';

export type Point = [number, number];

export interface SeriesDef {
  id: string;
  name: string;
  source: string;
  currency: string;
  /** Qué tiene de aproximado frente al M2 de TradingView, si es el caso. */
  approx?: string;
  load: () => Promise<Point[]>;
}

const month = (y: number, m: number) => Date.UTC(y, m - 1, 1);
const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

function clean(points: Point[], scale = 1): Point[] {
  const byTime = new Map<number, number>();
  for (const [t, v] of points) if (Number.isFinite(t) && Number.isFinite(v) && v > 0) byTime.set(t, v * scale);
  const out = [...byTime].sort((a, b) => a[0] - b[0]) as Point[];
  if (!out.length) throw new Error('la fuente respondió sin valores');
  return out;
}

/** Una descarga compartida por varias series se hace una sola vez mientras está en curso. */
const inflight = new Map<string, Promise<any>>();
function shared<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const cur = inflight.get(key);
  if (cur) return cur;
  const p = fn().finally(() => setTimeout(() => inflight.delete(key), 60_000).unref?.());
  inflight.set(key, p);
  return p;
}

// ── Fuentes ───────────────────────────────────────────────────────────────

async function fred(id: string, scale = 1): Promise<Point[]> {
  const csv = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`);
  const rows = csv.trim().split(/\r?\n/);
  if (!/^(observation_date|DATE),/i.test(rows[0])) throw new Error('FRED respondió algo que no es el CSV esperado');
  return clean(rows.slice(1).map((r) => { const [d, v] = r.split(','); return [day(d), v === '' || v === '.' ? NaN : Number(v)]; }), scale);
}

async function ecb(flow: string, key: string): Promise<{ key: string; period: string; value: number; cols: Record<string, string> }[]> {
  const csv = await getText(`https://data-api.ecb.europa.eu/service/data/${flow}/${key}?format=csvdata&detail=dataonly`, { accept: 'text/csv, */*', timeoutMs: 150_000 });
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const names = head.split(',');
  return rows.map((r) => {
    const f = r.split(',');
    const cols = Object.fromEntries(names.map((n, i) => [n, f[i]]));
    return { key: cols.KEY, period: cols.TIME_PERIOD, value: cols.OBS_VALUE === '' ? NaN : Number(cols.OBS_VALUE), cols };
  });
}
const ym = (p: string) => month(Number(p.slice(0, 4)), Number(p.slice(5, 7)));

async function ecbMoney(): Promise<Point[]> {
  return clean((await ecb('BSI', 'M.U2.Y.V.M20.X.1.U2.2300.Z01.E')).map((r) => [ym(r.period), r.value]), 1e6);
}

async function ecbFinland(): Promise<Point[]> {
  const rows = await ecb('BSI', 'M.FI.N.A.L21+L22+L23.A.1.U2.2300.Z01.E');
  const sum = new Map<number, { v: number; n: number }>();
  for (const r of rows) {
    if (!Number.isFinite(r.value)) continue;
    const t = ym(r.period);
    const s = sum.get(t) ?? { v: 0, n: 0 };
    s.v += r.value; s.n++;
    sum.set(t, s);
  }
  // Solo meses con los tres componentes: un mes a medias parecería una caída.
  return clean([...sum].filter(([, s]) => s.n === 3).map(([t, s]) => [t, s.v]), 1e6);
}

async function china(): Promise<Point[]> {
  const j = await getJson('https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CURRENCY_SUPPLY&columns=REPORT_DATE,BASIC_CURRENCY&pageNumber=1&pageSize=500&sortColumns=REPORT_DATE&sortTypes=-1&source=WEB&client=WEB');
  return clean(j.result.data.map((r: any) => [ym(r.REPORT_DATE), Number(r.BASIC_CURRENCY)]), 1e8);
}

async function japan(): Promise<Point[]> {
  const j = await getJson('https://www.stat-search.boj.or.jp/api/v1/getDataCode?format=json&lang=en&db=MD02&code=MAM1NAM2M2MO');
  const v = j.RESULTSET[0].VALUES;
  return clean(v.SURVEY_DATES.map((d: number | string, i: number) => [month(Number(String(d).slice(0, 4)), Number(String(d).slice(4, 6))), v.VALUES[i] === null ? NaN : Number(v.VALUES[i])]), 1e8);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function england(): Promise<Point[]> {
  const csv = await getText('https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/1990&Dateto=now&SeriesCodes=LPMVWYH&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N');
  return clean(csv.trim().split(/\r?\n/).slice(1).map((r) => {
    const [d, v] = r.split(',');
    const [, mon, y] = d.trim().split(' ');
    return [month(Number(y), MONTHS.indexOf(mon) + 1), Number(v)];
  }), 1e6);
}

async function canada(): Promise<Point[]> {
  const csv = await getText('https://www.bankofcanada.ca/valet/observations/V41552796/csv?start_date=1990-01-01');
  const rows = csv.slice(csv.indexOf('OBSERVATIONS')).split(/\r?\n/).map((r) => r.replace(/"/g, '').split(','));
  return clean(rows.filter((r) => /^\d{4}-\d\d-\d\d$/.test(r[0])).map((r) => [ym(r[0]), Number(r[1])]), 1e6);
}

async function swiss(): Promise<Point[]> {
  const csv = await getText('https://data.snb.ch/api/cube/snbmonagg/data/csv/en');
  const rows = csv.split(/\r?\n/).map((r) => r.replace(/"/g, '').split(';'));
  return clean(rows.filter((r) => r[1] === 'B' && r[2] === 'GM2').map((r) => [ym(r[0]), r[3] ? Number(r[3]) : NaN]), 1e6);
}

async function russia(): Promise<Point[]> {
  const j = await getJson(`https://www.cbr.ru/dataservice/data?y1=2000&y2=${new Date().getUTCFullYear()}&publicationId=5&datasetId=7&measureId=`);
  const total = j.headerData.find((h: any) => h.elname.trim() === 'Всего');
  if (!total) throw new Error('el Banco de Rusia ya no publica la columna «Всего»');
  // Cada saldo viene fechado el día 1 del mes siguiente: se asigna al mes que cierra. Miles de millones de rublos.
  return clean(j.RawData.filter((r: any) => r.element_id === total.id).map((r: any) => {
    const d = new Date(`${r.date}Z`);
    return [Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1), Number(r.obs_val)];
  }), 1e9);
}

async function taiwan(): Promise<Point[]> {
  const csv = await getText('https://www.cbc.gov.tw/public/data/OpenData/%E7%B6%93%E7%A0%94%E8%99%95/EF15M01.csv', { accept: '*/*', tries: 6 });
  const rows = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((r) => r.split(',').map((c) => c.replace(/"/g, '').trim()));
  const col = rows[0].findIndex((h) => /(Ｍ２|M2)\s*-\s*原始值/.test(h));
  if (col < 0) throw new Error('no aparece la columna «M2 - 原始值»');
  return clean(rows.slice(1).map((r) => [ym(r[0].replace('M', '-')), Number(r[col])]), 1e6);
}

async function hongKong(): Promise<Point[]> {
  const out: Point[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const j = await getJson(`https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/money/supply-adjusted?pagesize=${size}&offset=${offset}`);
    const rec: any[] = j.result?.records ?? [];
    for (const r of rec) out.push([ym(r.end_of_month), r.m2_total === null ? NaN : Number(r.m2_total)]);
    if (rec.length < size) break;
  }
  return clean(out, 1e6);
}

async function singapore(): Promise<Point[]> {
  const load = async (t: string): Promise<Point[]> => {
    const j = await getJson(`https://tablebuilder.singstat.gov.sg/api/table/tabledata/${t}?search=M2&limit=2000`);
    const row = j.Data.row.find((r: any) => r.rowText.trim() === 'M2');
    if (!row) throw new Error(`la tabla ${t} no trae la fila M2`);
    return row.columns.map((c: any) => {
      const [y, m] = c.key.split(' ');
      return [month(Number(y), MONTHS.indexOf(m) + 1), Number(c.value)];
    });
  };
  const [old, cur] = await Promise.all([load('M920281'), load('M701111')]);
  return clean([...old, ...cur], 1e6);
}

async function brazil(): Promise<Point[]> {
  const j = await getJson('https://api.bcb.gov.br/dados/serie/bcdata.sgs.27810/dados?formato=json');
  return clean(j.map((r: any) => {
    const [, m, y] = r.data.split('/');
    return [month(Number(y), Number(m)), r.valor === null || r.valor === '' ? NaN : Number(r.valor)];
  }), 1e3);
}

const IMF: Record<string, string> = { NZ: 'NZL', CO: 'COL', MX: 'MEX', AE: 'ARE', TR: 'TUR', ZA: 'ZAF', PH: 'PHL' };
async function imf(country: string): Promise<Point[]> {
  const xml = await shared('imf', () => getText(`https://api.imf.org/external/sdmx/2.1/data/MFS_MA/${Object.values(IMF).join('+')}.BM_MAI.XDC.M`));
  const m = new RegExp(`<Series COUNTRY="${IMF[country]}"[^>]*>(.*?)</Series>`, 's').exec(xml);
  if (!m) throw new Error(`el FMI no devolvió ${IMF[country]}`);
  return clean([...m[1].matchAll(/TIME_PERIOD="(\d{4})-M(\d\d)" OBS_VALUE="([^"]+)"/g)].map((o) => [month(Number(o[1]), Number(o[2])), Number(o[3])]));
}

// ── Divisas: cada serie es USD por 1 unidad de la moneda ──────────────────

const FRED_DIRECT: Record<string, string> = { EUR: 'DEXUSEU', GBP: 'DEXUSUK', AUD: 'DEXUSAL', NZD: 'DEXUSNZ' };
const FRED_INVERSE: Record<string, string> = {
  JPY: 'DEXJPUS', CAD: 'DEXCAUS', CHF: 'DEXSZUS', CNY: 'DEXCHUS', TWD: 'DEXTAUS', HKD: 'DEXHKUS', SGD: 'DEXSIUS', BRL: 'DEXBZUS',
  INR: 'DEXINUS', MXN: 'DEXMXUS', ZAR: 'DEXSFUS', KRW: 'DEXKOUS', SEK: 'DEXSDUS', NOK: 'DEXNOUS', DKK: 'DEXDNUS', THB: 'DEXTHUS', MYR: 'DEXMAUS',
};
const ECB_FX = ['PHP', 'TRY', 'IDR', 'PLN', 'CZK', 'HUF', 'ILS', 'RON'];

const invert = (p: Point[]): Point[] => p.map(([t, v]) => [t, 1 / v]);

async function ecbFx(ccy: string): Promise<Point[]> {
  const rows = await shared('ecbfx', () => ecb('EXR', `D.USD+${ECB_FX.join('+')}.EUR.SP00.A`));
  const usd = new Map<string, number>();
  for (const r of rows) if (r.cols.CURRENCY === 'USD') usd.set(r.period, r.value);
  return clean(rows.filter((r) => r.cols.CURRENCY === ccy).map((r) => [day(r.period), (usd.get(r.period) ?? NaN) / r.value]));
}

async function rub(): Promise<Point[]> {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  // Desde 1998, cuando el rublo se redenominó.
  const xml = await getText(`https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1=01/01/1998&date_req2=${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}&VAL_NM_RQ=R01235`);
  return invert(clean([...xml.matchAll(/<Record Date="(\d\d)\.(\d\d)\.(\d{4})"[^>]*>.*?<Nominal>([\d]+)<\/Nominal><Value>([\d,]+)<\/Value>/gs)].map((m) => [
    Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])), Number(m[5].replace(',', '.')) / Number(m[4]),
  ])));
}

async function cop(): Promise<Point[]> {
  const j = await getJson('https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=50000&$select=valor,vigenciadesde&$order=vigenciadesde');
  return invert(clean(j.map((r: any) => [day(r.vigenciadesde), Number(r.valor)])));
}

// ── Catálogo ──────────────────────────────────────────────────────────────

const M2 = (cc: string, currency: string, name: string, source: string, load: () => Promise<Point[]>, approx?: string): SeriesDef => ({ id: `${cc}M2`, currency, name: `${name} - M2`, source, load, approx });
const imfApprox = (extra = '') => `dinero amplio del FMI (MFS_MA, BM_MAI), no el M2 nacional exacto${extra}`;

export const SERIES: SeriesDef[] = [
  M2('US', 'USD', 'Estados Unidos', 'FRED M2SL', () => fred('M2SL', 1e9)),
  M2('EU', 'EUR', 'Zona euro', 'Banco Central Europeo, BSI', ecbMoney),
  M2('CN', 'CNY', 'China', 'Banco Popular de China vía Eastmoney', china),
  M2('JP', 'JPY', 'Japón', 'Banco de Japón, MD02', japan),
  M2('GB', 'GBP', 'Reino Unido', 'Banco de Inglaterra, LPMVWYH', england),
  M2('CA', 'CAD', 'Canadá', 'Banco de Canadá, V41552796', canada),
  M2('CH', 'CHF', 'Suiza', 'Banco Nacional Suizo, snbmonagg', swiss),
  M2('RU', 'RUB', 'Rusia', 'Banco de Rusia', russia),
  M2('TW', 'TWD', 'Taiwán', 'Banco Central de Taiwán, EF15M01', taiwan),
  M2('HK', 'HKD', 'Hong Kong', 'Autoridad Monetaria de Hong Kong', hongKong),
  M2('SG', 'SGD', 'Singapur', 'SingStat, M920281 y M701111', singapore),
  M2('BR', 'BRL', 'Brasil', 'Banco Central do Brasil, SGS 27810', brazil),
  M2('NZ', 'NZD', 'Nueva Zelanda', 'FMI', () => imf('NZ'), imfApprox()),
  M2('CO', 'COP', 'Colombia', 'FMI', () => imf('CO'), imfApprox()),
  M2('MX', 'MXN', 'México', 'FMI', () => imf('MX'), imfApprox()),
  M2('AE', 'AED', 'Emiratos Árabes Unidos', 'FMI', () => imf('AE'), imfApprox()),
  M2('TR', 'TRY', 'Turquía', 'FMI', () => imf('TR'), imfApprox()),
  M2('ZA', 'ZAR', 'Sudáfrica', 'FMI', () => imf('ZA'), imfApprox()),
  M2('PH', 'PHP', 'Filipinas', 'FMI', () => imf('PH'), imfApprox()),
  M2('IN', 'INR', 'India', 'OCDE en FRED, MANMM101INM189S', () => fred('MANMM101INM189S'), 'es el M1 de la OCDE, no el M2'),
  M2('FI', 'EUR', 'Finlandia', 'Banco Central Europeo, BSI (L21 + L22 + L23)', ecbFinland, 'son los depósitos en bancos finlandeses, sin el efectivo'),
];

const fx = (ccy: string, source: string, load: () => Promise<Point[]>, approx?: string): SeriesDef => ({ id: `FX_${ccy}`, currency: 'USD', name: `USD por 1 ${ccy}`, source, load, approx });

for (const [c, id] of Object.entries(FRED_DIRECT)) SERIES.push(fx(c, `FRED ${id}`, () => fred(id)));
for (const [c, id] of Object.entries(FRED_INVERSE)) SERIES.push(fx(c, `FRED ${id}`, async () => invert(await fred(id))));
for (const c of ECB_FX) SERIES.push(fx(c, 'Tipo de referencia del BCE cruzado con EUR/USD', () => ecbFx(c)));
SERIES.push(
  fx('RUB', 'Banco de Rusia', rub),
  fx('COP', 'TRM, datos.gov.co', cop),
  fx('AED', 'Paridad fija: 3,6725 AED por USD', async () => [[Date.UTC(1997, 10, 1), 1 / 3.6725]]),
  fx('FIM', 'EUR/USD y paridad fija: 5,94573 FIM por EUR', async () => (await fred('DEXUSEU')).map(([t, v]) => [t, v / 5.94573])),
);
