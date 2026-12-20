// Barra de Bar Replay sobre el control de repetición de Vela.
import { toast, ws } from '../app';
import { h, iconBtn } from '../core/dom';
import { when } from '../core/format';

const $when = h('span', { class: 'gl-muted', role: 'status' });
const $date = h('input', { type: 'datetime-local', 'aria-label': 'Inicio de la repetición' });
const $speed = h('select', { 'aria-label': 'Velocidad' }, ...[['3000', '1 vela cada 3 s'], ['1000', '1 vela/s'], ['500', '2 velas/s'], ['200', '5 velas/s'], ['100', '10 velas/s']].map(([v, t]) => h('option', { value: v, selected: v === '500' }, t)));
let unpick: (() => void) | null = null;

const $pick = h('button', { class: 'gl-btn', type: 'button', onclick: () => pick() }, 'Elegir en el gráfico');
const $play = iconBtn('play', 'Reproducir o pausar', () => {
  const r = ws().replay;
  if (!r.state.active) { toast('Elige primero desde qué vela empezar.'); return; }
  if (r.state.playing) r.pause(); else r.play(Number($speed.value));
});
const $step = iconBtn('step', 'Avanzar una vela', () => { if (ws().replay.state.active) ws().replay.step(); else toast('Elige primero desde qué vela empezar.'); });
export const $replay = h('div', { class: 'gl-replay', role: 'toolbar', 'aria-label': 'Repetición de velas', hidden: true },
  h('b', {}, 'Bar Replay'), $pick, $date, h('button', { class: 'gl-btn', type: 'button', onclick: () => { const t = new Date($date.value).getTime(); if (t) void start(t); } }, 'Ir a la fecha'),
  $step, $play, $speed, $when, iconBtn('close', 'Salir de la repetición', () => toggleReplay(false)));

function pick(): void {
  unpick?.();
  $pick.textContent = 'Pulsa una vela…';
  const offs = ws().cells().map((c) => c.chart.renderer.onClick((e) => { const t = (e as { time?: number | null }).time; if (t) { unpick?.(); void start(t); } }));
  unpick = () => { offs.forEach((f) => f()); unpick = null; $pick.textContent = 'Elegir en el gráfico'; };
}

async function start(from: number): Promise<void> {
  if (ws().replay.state.active) ws().replay.stop();
  try { await ws().replay.start({ from }); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
  paint();
}

function paint(): void {
  const s = ws().replay.state;
  $play.classList.toggle('on', s.playing);
  $when.textContent = s.active && s.cursorTime ? `${when(s.cursorTime)} · faltan ${s.remaining}` : 'Sin iniciar';
}

export function toggleReplay(open = $replay.hidden): void {
  $replay.hidden = !open;
  if (!open) { unpick?.(); if (ws().replay.state.active) ws().replay.stop(); }
  paint();
}
export function startReplayUi(): void {
  for (const ev of ['replay:start', 'replay:step', 'replay:play', 'replay:pause', 'replay:end'] as const) ws().replay.on(ev, paint);
  $speed.addEventListener('change', () => { if (ws().replay.state.playing) ws().replay.play(Number($speed.value)); });
  $replay.addEventListener('keydown', (e) => e.stopPropagation());
}
