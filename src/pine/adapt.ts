// «Adaptar con IA»: arma un texto para pegar en un asistente. La app no llama a ninguna IA.
import { h, modal } from '../core/dom';
import catalog from './catalog.json';
import { pineVersion, type Mode } from './mode';

const CATALOG = catalog as unknown as Record<string, [0 | 1, 0 | 1, string]>;

/** Posición que trae el mensaje de PineTS («… at 5:10»), o la primera aparición del nombre que falló. */
export function locate(code: string, error: string): { line: number; col: number; len: number; exact: boolean } | null {
  const m = /\bat (\d+):(\d+)/.exec(error) ?? /line (\d+)(?:,? col(?:umn)? (\d+))?/i.exec(error);
  if (m) return { line: Number(m[1]), col: Math.max(1, Number(m[2] ?? 1)), len: 1, exact: true };
  const name = missingName(error);
  if (!name) return null;
  const lines = code.split('\n');
  for (const word of [name, name.split('.').pop()!]) {
    for (let i = 0; i < lines.length; i++) {
      const col = lines[i].replace(/\/\/.*$/, '').search(new RegExp(`(?<![\\w.])${word.replace(/\./g, '\\.')}\\b`));
      if (col >= 0) return { line: i + 1, col: col + 1, len: word.length, exact: false };
    }
  }
  return null;
}

/** «ta.foo is not a function» → «ta.foo». */
export function missingName(error: string): string | null {
  const m = /([\w$.]+) is not (?:a function|defined)/.exec(error);
  return m ? m[1].replace(/^\$\.(pine\.|context\.)?/, '').replace(/^context\.(pine\.)?/, '') : null;
}

function relevantDocs(code: string, error: string): string {
  const used = new Set([...code.matchAll(/\b([a-z]+)\.[a-zA-Z_]\w*/g)].map((m) => m[1]));
  const failed = missingName(error)?.split('.')[0];
  const spaces = [...(failed ? [failed] : []), ...used].filter((v, i, a) => a.indexOf(v) === i);
  const lines: string[] = [];
  for (const ns of spaces) {
    const names = Object.entries(CATALOG).filter(([k]) => k.startsWith(`${ns}.`));
    if (!names.length) continue;
    const ok = names.filter(([, v]) => v[0]).map(([k, v]) => (v[1] ? `${k}()` : k));
    const no = names.filter(([, v]) => !v[0]).map(([k]) => k);
    lines.push(`- ${ns}: ${ok.join(', ')}${no.length ? `. NO implementado: ${no.join(', ')}` : ''}`);
  }
  return lines.join('\n');
}

export function aiPrompt(o: { code: string; error: string; mode: Mode; symbol: string; timeframe: string }): string {
  const v = pineVersion(o.code);
  const lang = o.mode === 'pine' ? `Pine Script v${v ?? '?'}` : 'PineTS (JavaScript)';
  return `Necesito adaptar un indicador escrito en ${lang} para que funcione en PineTS ${__PINETS_VERSION__}, un motor que ejecuta Pine Script fuera de TradingView.

## Error real
\`\`\`
${o.error}
\`\`\`
Gráfico: ${o.symbol}, temporalidad ${o.timeframe}.

## Código completo
\`\`\`${o.mode === 'pine' ? 'pinescript' : 'javascript'}
${o.code}
\`\`\`

## Qué sabe hacer PineTS ${__PINETS_VERSION__}
Funciones y variables documentadas en los grupos que usa el script:
${relevantDocs(o.code, o.error) || '- (el script no usa grupos con nombre)'}

Limitaciones a tener en cuenta:
- fill() entre dos hline() no dibuja nada: usa bgcolor() o fill() entre dos plot().
- Si request.security() pide un símbolo que la app no tiene, la serie llega como na. Hay datos de Binance, Coinbase, Hyperliquid, ECONOMICS:XXM2 y divisas FX:/FX_IDC:.
- request.economic, request.financial, request.earnings, request.dividends, request.splits y request.seed no están implementados.

## Instrucciones
1. Corrige solo lo necesario para que el error desaparezca y conserva el comportamiento: mismos cálculos, entradas, colores, textos y alertas.
2. Si una función no existe en PineTS, reescríbela con funciones que sí estén en la lista, con el mismo resultado numérico.
3. No inventes funciones ni datos. Si algo no se puede reproducir, dilo y explica qué cambia.
4. ${o.mode === 'pine' ? `Mantén la primera línea //@version=${v ?? 6}.` : 'Mantén la forma ($) => { … } y no uses la red ni el DOM.'}
5. Devuelve el script completo en un solo bloque de código y, después, una lista corta de los cambios.
`;
}

export async function openAdapt(prompt: string): Promise<void> {
  let copied = false;
  try { await navigator.clipboard.writeText(prompt); copied = true; } catch { /* sin permiso: queda el texto para copiar a mano */ }
  const area = h('textarea', { class: 'gl-prompt', readOnly: true, value: prompt, rows: 16, 'aria-label': 'Texto para la IA' });
  const status = h('p', { class: copied ? 'gl-ok' : 'gl-warn', role: 'status' }, copied ? 'Copiado al portapapeles. Pégalo en tu asistente.' : 'El navegador no permitió copiar. Selecciona el texto y cópialo.');
  const link = (text: string, url: string) => h('a', { class: 'gl-btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
  modal('Adaptar con IA', h('div', {}, status, area, h('p', { class: 'gl-muted' }, 'La app no envía nada: tú decides dónde pegarlo. Después, pega la respuesta en el editor y ejecútala.')), {
    wide: true,
    footer: [
      h('button', { class: 'gl-btn', onclick: () => { area.select(); void navigator.clipboard.writeText(prompt).then(() => { status.className = 'gl-ok'; status.textContent = 'Copiado al portapapeles.'; }); } }, 'Copiar de nuevo'),
      link('Abrir ChatGPT', 'https://chatgpt.com/'),
      link('Abrir Claude', 'https://claude.ai/new'),
    ],
  });
}
