// Plugin de Vite: sirve series macro oficiales en /api/macro/... tanto en `dev` como en `preview`.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { SERIES, type Point, type SeriesDef } from './sources';

const TTL = 8 * 3600_000; // renovar cada 8 horas
/** Lo que usan los scripts de M2 global; el resto se descarga cuando algo lo pide. */
const PRELOAD = new Set(SERIES.filter((s) => s.id.endsWith('M2')).flatMap((s) => [s.id, `FX_${s.currency}`]).concat('FX_FIM'));
const RETRY_AFTER_ERROR = 5 * 60_000;

interface Entry { fetchedAt: number; points: Point[] }
interface State { entry?: Entry; loading?: Promise<void>; error?: string; errorAt?: number; disk?: Promise<void> }

const USABLE = 45 * 86_400_000; // una copia más vieja que esto se avisa como fallo

/** `web`: escribe las series como archivos del sitio, para un hosting sin servidor propio. */
export function macroPlugin(web = false): Plugin {
  const byId = new Map(SERIES.map((s) => [s.id, s]));
  const states = new Map<string, State>();
  let dir = '';
  let seed = ''; // copia incluida en el proyecto, por si una fuente falla o bloquea al servidor que compila
  // Con prefijo: «COM2.json» es un nombre reservado de Windows y Git no puede leerlo.
  const seedFile = (id: string): string => join(seed, `serie-${id}.json`);

  const state = (id: string): State => {
    let s = states.get(id);
    if (!s) states.set(id, (s = {}));
    return s;
  };

  const fromDisk = (def: SeriesDef): Promise<void> => {
    const s = state(def.id);
    s.disk ??= readFile(join(dir, `${def.id}.json`), 'utf8')
      .catch(() => readFile(seedFile(def.id), 'utf8'))
      .then((t) => { s.entry ??= JSON.parse(t) as Entry; })
      .catch(() => undefined);
    return s.disk;
  };

  const refresh = (def: SeriesDef): Promise<void> => {
    const s = state(def.id);
    s.loading ??= def.load()
      .then(async (points) => {
        s.entry = { fetchedAt: Date.now(), points };
        s.error = undefined;
        await mkdir(dir, { recursive: true });
        const file = join(dir, `${def.id}.json`);
        const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`; // dos servidores a la vez no deben pisarse
        await writeFile(tmp, JSON.stringify(s.entry));
        await rename(tmp, file);
      })
      .catch((e: unknown) => {
        s.error = e instanceof Error ? e.message : String(e);
        s.errorAt = Date.now();
      })
      .finally(() => { s.loading = undefined; });
    return s.loading;
  };

  /** Copia guardada al instante (renovando por detrás si venció); sin copia, espera la descarga. */
  const serve = async (def: SeriesDef): Promise<State> => {
    await fromDisk(def);
    const s = state(def.id);
    const fresh = s.entry && Date.now() - s.entry.fetchedAt < TTL;
    const cooling = s.error && Date.now() - (s.errorAt ?? 0) < RETRY_AFTER_ERROR;
    if (!fresh && !cooling) {
      const p = refresh(def);
      if (!s.entry) await p;
    }
    return s;
  };

  const describe = (def: SeriesDef, s: State) => ({
    id: def.id, name: def.name, source: def.source, currency: def.currency, approx: def.approx ?? null,
    fetchedAt: s.entry?.fetchedAt ?? null,
    stale: !!s.entry && Date.now() - s.entry.fetchedAt >= TTL,
    error: s.error ?? null,
    from: s.entry?.points[0]?.[0] ?? null,
    to: s.entry?.points.at(-1)?.[0] ?? null,
    last: s.entry?.points.at(-1)?.[1] ?? null,
  });

  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    const send = (code: number, body: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (path === '/' || path === '/status') {
      await Promise.all(SERIES.map(fromDisk));
      return send(200, SERIES.map((d) => describe(d, state(d.id))));
    }
    const m = /^\/series\/([A-Z0-9_]+)$/.exec(path);
    if (!m) return next();
    const def = byId.get(m[1]);
    if (!def) return send(404, { error: `No hay una fuente gratuita configurada para ${m[1]}` });
    const s = await serve(def);
    if (!s.entry) return send(502, { ...describe(def, s), error: s.error ?? 'sin datos' });
    send(200, { ...describe(def, s), points: s.entry.points });
  };

  const attach = (server: { middlewares: { use: (path: string, fn: any) => void } }) => {
    server.middlewares.use('/api/macro', (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      handler(req, res, next).catch((e) => { res.statusCode = 500; res.end(JSON.stringify({ error: String(e) })); });
    });
    // Precarga por detrás: la primera descarga completa tarda (el BCE es lento).
    setTimeout(() => { for (const d of SERIES) if (PRELOAD.has(d.id)) void serve(d); }, 1500).unref();
  };

  const emitAll = async (emit: (fileName: string, body: string) => void) => {
    await Promise.all(SERIES.map(async (d) => {
      await fromDisk(d);
      const s = state(d.id);
      // En GitHub la copia incluida es solo respaldo: siempre se intenta renovar.
      if (process.env.CI || !s.entry || Date.now() - s.entry.fetchedAt >= TTL) await refresh(d);
    }));
    const missing = SERIES.filter((d) => !state(d.id).entry || state(d.id).error);
    if (missing.length) {
      await new Promise((r) => setTimeout(r, 30_000)); // segunda vuelta: los rechazos por exceso de pedidos se pasan solos
      await Promise.all(missing.map(refresh));
    }
    await mkdir(seed, { recursive: true });
    const status = [];
    for (const d of SERIES) {
      const s = state(d.id);
      if (s.error) console.warn(`[macro] ${d.id}: ${s.error}${s.entry ? ' (se usa la copia)' : ''}`);
      if (!s.entry) { status.push(describe(d, s)); continue; }
      const entry: Entry = { fetchedAt: s.entry.fetchedAt, points: s.entry.points.map(([t, v]) => [t, Number(v.toPrecision(10))]) };
      const info = { ...describe(d, s), stale: false, error: Date.now() - entry.fetchedAt > USABLE ? s.error ?? 'sin renovar' : null };
      status.push(info);
      emit(`macro/${d.id}.json`, JSON.stringify({ ...info, points: entry.points }));
      await writeFile(seedFile(d.id), JSON.stringify(entry));
    }
    // Sin una de estas no hay M2 global: mejor no publicar y dejar en línea la versión anterior.
    const lost = [...PRELOAD].filter((id) => byId.has(id) && !state(id).entry);
    if (lost.length) throw new Error(`Faltan series macro: ${lost.join(', ')}`);
    emit('macro/status.json', JSON.stringify(status));
  };

  return {
    name: 'grafico-local-macro',
    configResolved(c) { dir = join(c.root, 'node_modules', '.cache', 'grafico-local', 'macro'); seed = join(c.root, 'datos-macro'); },
    async generateBundle() {
      if (web) await emitAll((fileName, source) => { this.emitFile({ type: 'asset', fileName, source }); });
    },
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
