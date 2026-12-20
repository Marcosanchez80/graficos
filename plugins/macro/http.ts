// Descargas con límite de pedidos simultáneos por servidor, tiempo máximo y reintentos.
const MAX_PER_HOST = 2;
/** FRED rechaza con 403 los pedidos simultáneos: de a uno. */
const HOST_LIMIT: Record<string, number> = { 'fred.stlouisfed.org': 1 };
/** …y también los pedidos muy seguidos: pausa antes de ceder el turno. */
const HOST_PAUSE: Record<string, number> = { 'fred.stlouisfed.org': 800 };
const active = new Map<string, number>();
const queues = new Map<string, (() => void)[]>();

async function acquire(host: string): Promise<void> {
  const n = active.get(host) ?? 0;
  if (n < (HOST_LIMIT[host] ?? MAX_PER_HOST)) {
    active.set(host, n + 1);
    return;
  }
  // El cupo lo hereda quien espera: `release` no baja el contador cuando hay cola.
  await new Promise<void>((resolve) => {
    const q = queues.get(host) ?? [];
    q.push(resolve);
    queues.set(host, q);
  });
}

function release(host: string): void {
  const next = queues.get(host)?.shift();
  if (next) next();
  else active.set(host, Math.max(0, (active.get(host) ?? 1) - 1));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getText(url: string, opts: { accept?: string; timeoutMs?: number; tries?: number } = {}): Promise<string> {
  const { accept = '*/*', timeoutMs = 90_000, tries = 4 } = opts;
  const host = new URL(url).host;
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(1500 * 2 ** (i - 1));
    await acquire(host);
    try {
      const res = await fetch(url, {
        headers: { Accept: accept, 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} de ${host}`);
      return await res.text();
    } catch (e) {
      last = e;
    } finally {
      const pause = HOST_PAUSE[host];
      if (pause) setTimeout(() => release(host), pause);
      else release(host);
    }
  }
  const msg = last instanceof Error ? last.message : String(last);
  throw new Error(msg.includes(host) ? msg : `${host}: ${msg}`);
}

export const getJson = async (url: string): Promise<any> => JSON.parse(await getText(url, { accept: 'application/json, */*' }));
