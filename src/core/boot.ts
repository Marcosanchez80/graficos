// Se ejecuta ANTES de que Vela cargue: Vela guarda su estado en `beforeunload` y pisaría
// cualquier cosa escrita justo antes de recargar, así que importar y restablecer se aplican aquí.
export const PREFIX = 'gl.';
const PENDING = 'glpending';

export const ownKeys = (): string[] => Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));

(function applyPending() {
  const raw = localStorage.getItem(PENDING);
  if (!raw) return;
  localStorage.removeItem(PENDING);
  try {
    const p = JSON.parse(raw) as { data?: Record<string, string> };
    ownKeys().forEach((k) => localStorage.removeItem(k));
    for (const [k, v] of Object.entries(p.data ?? {})) if (k.startsWith(PREFIX) && typeof v === 'string') localStorage.setItem(k, v);
  } catch (e) {
    console.error('No se pudo aplicar la copia pendiente', e);
  }
})();

export function scheduleRestore(data: Record<string, string>): void {
  localStorage.setItem(PENDING, JSON.stringify({ data }));
  location.reload();
}
export const scheduleReset = (): void => scheduleRestore({});

export function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) {
    console.error('No se pudo guardar', key, e);
  }
}
