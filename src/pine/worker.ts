// Worker oficial de vela-pinets: directo para Pine, y dentro de un iframe aislado para JavaScript.
import { PineWorkerEngine } from '@luxalgo/vela-pinets';

export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  terminate(): void;
}

let code: Promise<string> | null = null;

/**
 * Texto del worker oficial, sin modificar. El paquete lo lleva incrustado y no lo exporta; se toma
 * del Blob con el que su propio motor lo crea, reemplazando `Worker` solo durante esa llamada síncrona.
 */
function officialWorkerCode(): Promise<string> {
  if (code) return code;
  const RealWorker = window.Worker;
  const realCreate = URL.createObjectURL;
  const blobs: Blob[] = [];
  try {
    URL.createObjectURL = (o: Blob | MediaSource) => {
      if (o instanceof Blob) blobs.push(o);
      return realCreate.call(URL, o);
    };
    window.Worker = class { postMessage() {} addEventListener() {} terminate() {} } as unknown as typeof Worker;
    new PineWorkerEngine().prepare('', 'captura').catch(() => undefined);
  } finally {
    URL.createObjectURL = realCreate;
    window.Worker = RealWorker;
  }
  if (!blobs.length) throw new Error('vela-pinets ya no crea su worker desde un Blob: no se puede iniciar el motor aislado');
  code = blobs[0].text();
  return code;
}

export async function spawnOfficial(): Promise<WorkerLike> {
  const url = URL.createObjectURL(new Blob([await officialWorkerCode()], { type: 'application/javascript' }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  return w as unknown as WorkerLike;
}

// Dentro del iframe: origen opaco y sin red. El worker hereda esta política por crearse desde un blob.
const FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'"><script>
addEventListener('message', function init(e) {
  if (!e.ports[0]) return;
  removeEventListener('message', init);
  var port = e.ports[0];
  var w = new Worker(URL.createObjectURL(new Blob([e.data], { type: 'application/javascript' })));
  w.onmessage = function (m) { port.postMessage(m.data); };
  w.onerror = function (m) { port.postMessage({ kind: 'gl-crash', message: m.message }); };
  port.onmessage = function (m) { w.postMessage(m.data); };
});
</script>`;

export async function spawnSandboxed(): Promise<WorkerLike> {
  const src = await officialWorkerCode();
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.className = 'gl-sandbox';
    frame.style.display = 'none';
    frame.srcdoc = FRAME;
    const ch = new MessageChannel();
    frame.onload = () => {
      frame.onload = null;
      frame.contentWindow!.postMessage(src, '*', [ch.port2]);
      resolve({
        postMessage: (m) => ch.port1.postMessage(m),
        addEventListener: (_t, fn) => { ch.port1.onmessage = (e) => fn(e); },
        terminate: () => { ch.port1.close(); frame.remove(); },
      });
    };
    document.body.append(frame);
  });
}
