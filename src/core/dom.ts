type Props = Record<string, unknown>;
type Child = Node | string | number | null | undefined | false;

/** Crea un elemento. `on*` registra eventos; lo demás es atributo o propiedad. El texto nunca se interpreta como HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el && k !== 'list' && k !== 'form' && k !== 'style') (el as any)[k] = v;
    else el.setAttribute(k, String(v));
  }
  append(el, ...children);
  return el;
}

export function append(el: HTMLElement, ...children: Child[]): void {
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
}

export const ICONS = {
  pine: '<path d="M4 7l4 5-4 5M11 17h9"/>',
  list: '<path d="M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11"/>',
  bell: '<path d="M6 17V11a6 6 0 1112 0v6l1.500 2h-15zM10 21h4"/>',
  book: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11"/>',
  replay: '<path d="M11 6l-7 6 7 6zM20 6l-7 6 7 6z"/>',
  theme: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>',
  backup: '<path d="M12 4v11M8 11l4 4 4-4M4 19h16"/>',
  fx: '<path d="M4 19c4 0 3-14 8-14M6 11h7M14 13l6 7M20 13l-6 7"/>',
  star: '<path d="M12 4l2.500 5.200 5.500.800-4 4 1 5.600-5-2.700-5 2.700 1-5.600-4-4 5.500-.800z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  max: '<path d="M5 10V5h5M19 14v5h-5M5 5l6 6M19 19l-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  step: '<path d="M6 5l9 7-9 7zM18 5v14"/>',
  stop: '<path d="M6 6h12v12H6z"/>',
} as const;
export type IconName = keyof typeof ICONS;

export const iconSvg = (name: IconName, size = 20): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

export function icon(name: IconName, size = 20): HTMLElement {
  const s = h('span', { class: 'gl-ico' });
  s.innerHTML = iconSvg(name, size);
  return s;
}

export const iconBtn = (name: IconName, title: string, onclick: (e: MouseEvent) => void, size = 18): HTMLButtonElement =>
  h('button', { class: 'gl-iconbtn', type: 'button', title, 'aria-label': title, onclick }, icon(name, size));

/** Diálogo modal propio. Devuelve el cierre. */
export function modal(title: string, body: Node, opts: { wide?: boolean; onClose?: () => void; footer?: Node[] } = {}): () => void {
  const dlg = h('dialog', { class: `gl-dialog${opts.wide ? ' wide' : ''}`, 'aria-label': title });
  const close = () => dlg.close();
  dlg.append(
    h('header', {}, h('h2', {}, title), iconBtn('close', 'Cerrar', close)),
    h('div', { class: 'gl-dialog-body' }, body),
    ...(opts.footer ? [h('footer', {}, ...opts.footer)] : []),
  );
  dlg.addEventListener('close', () => { dlg.remove(); opts.onClose?.(); });
  dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('keydown', (e) => e.stopPropagation()); // que los atajos del gráfico no escuchen
  document.body.append(dlg);
  dlg.showModal();
  return close;
}

export function ask(title: string, text: string, yes: string, opts: { danger?: boolean; detail?: Node } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    let ok = false;
    const close = modal(title, h('div', {}, ...text.split('\n').map((t) => h('p', {}, t)), opts.detail ?? null), {
      onClose: () => resolve(ok),
      footer: [
        h('button', { class: 'gl-btn', onclick: () => close() }, 'Cancelar'),
        h('button', { class: `gl-btn ${opts.danger ? 'danger' : 'primary'}`, onclick: () => { ok = true; close(); } }, yes),
      ],
    });
  });
}

export interface Field { key: string; label: string; value?: string; options?: string[]; type?: string }
export function promptFields(title: string, fields: Field[], yes = 'Guardar'): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    let out: Record<string, string> | null = null;
    const inputs = fields.map((f) => f.options
      ? h('select', { name: f.key }, ...f.options.map((o) => h('option', { value: o, selected: o === f.value }, o)))
      : h('input', { name: f.key, type: f.type ?? 'text', value: f.value ?? '', autocomplete: 'off' }));
    const submit = (e: Event) => {
      e.preventDefault();
      out = Object.fromEntries(fields.map((f, i) => [f.key, inputs[i].value.trim()]));
      close();
    };
    const form = h('form', { class: 'gl-form', onsubmit: submit },
      ...fields.map((f, i) => h('label', {}, h('span', {}, f.label), inputs[i])),
      h('button', { class: 'gl-btn primary', type: 'submit' }, yes));
    const close = modal(title, form, { onClose: () => resolve(out) });
    const first = inputs[0];
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  });
}

export function download(name: string, text: string, type = 'text/plain'): void {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', accept, style: 'display:none' });
    const done = (f: File | null) => { resolve(f); i.remove(); };
    i.addEventListener('change', () => done(i.files?.[0] ?? null));
    i.addEventListener('cancel', () => done(null));
    document.body.append(i);
    i.click();
  });
}

export class Signal<T = void> {
  private readonly fns = new Set<(v: T) => void>();
  on(fn: (v: T) => void): () => void { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  emit(v: T): void { for (const f of [...this.fns]) f(v); }
}
