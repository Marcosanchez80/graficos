import { load, save } from '../core/boot';

export type Mode = 'pine' | 'pinets';
export const MODE_LABEL: Record<Mode, string> = { pine: 'Pine Script', pinets: 'PineTS (JavaScript)' };

/** Igual que PineTS: `//@version=N` en su propia línea. Con ella es Pine; sin ella, PineTS lo toma como JavaScript. */
export function pineVersion(code: string): number | null {
  const m = /^\s*\/\/\s*@version\s*=\s*(\d+)\s*$/m.exec(code);
  return m ? Number(m[1]) : null;
}

/** Motivo por el que el código no corresponde al modo elegido, o null si corresponde. */
export function modeError(code: string, mode: Mode): string | null {
  if (!code.trim()) return 'El editor está vacío.';
  const v = pineVersion(code);
  if (mode === 'pinets') return v === null ? null : `El código tiene //@version=${v}: es Pine Script. Cambia el modo a Pine Script para ejecutarlo.`;
  if (v === null) return 'Falta la línea //@version=6 (o 5), obligatoria en modo Pine Script. Si tu código es JavaScript, cambia el modo a PineTS (JavaScript).';
  if (v !== 5 && v !== 6) return `El script declara //@version=${v}. Aquí solo se aceptan las versiones 5 y 6: conviértelo antes en el editor de TradingView.`;
  return null;
}

async function hash(code: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** El permiso vale para ese código exacto: si cambia una letra, se vuelve a preguntar. */
export const jsAllowed = async (code: string): Promise<boolean> => load<string[]>('jsok', []).includes(await hash(code));
export async function allowJs(code: string): Promise<void> {
  const id = await hash(code);
  save('jsok', [...load<string[]>('jsok', []).filter((x) => x !== id), id].slice(-200));
}
