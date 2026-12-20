// WebSocket con reconexión y espera creciente (1 s, 2 s, 4 s… hasta 60 s).
export interface SocketHandlers {
  onOpen?: (send: (msg: unknown) => void, reopened: boolean) => void;
  onMessage: (data: any) => void;
  onState?: (connected: boolean) => void;
}

const MAX_WAIT = 60_000;

export class ResilientSocket {
  private ws: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fails = 0;
  private opened = false;
  private closed = false;

  constructor(private readonly url: string, private readonly h: SocketHandlers) {
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    this.connect();
  }

  get connected(): boolean { return this.ws?.readyState === WebSocket.OPEN; }

  send = (msg: unknown): void => { if (this.connected) this.ws!.send(JSON.stringify(msg)); };

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    this.drop();
  }

  private onOnline = (): void => { this.fails = 0; if (!this.connected) this.retry(0); };
  private onOffline = (): void => { this.drop(); this.h.onState?.(false); this.retry(); };

  private drop(): void {
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); }
  }

  private retry(wait = Math.min(MAX_WAIT, 1000 * 2 ** this.fails++) * (0.8 + Math.random() * 0.4)): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.connect(), wait);
  }

  private connect(): void {
    if (this.closed) return;
    this.drop();
    let ws: WebSocket;
    try { ws = new WebSocket(this.url); } catch { this.retry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      const reopened = this.opened;
      this.opened = true;
      this.h.onState?.(true);
      this.h.onOpen?.(this.send, reopened);
    };
    ws.onmessage = (e) => {
      this.fails = 0; // solo los datos demuestran que la conexión sirve
      let data: unknown;
      try { data = JSON.parse(e.data as string); } catch { return; }
      this.h.onMessage(data);
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.h.onState?.(false); this.retry(); } };
    ws.onerror = () => ws.close();
  }
}
