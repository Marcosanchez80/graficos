// «Mis indicadores»: biblioteca local de scripts.
import { load, save } from '../core/boot';
import { Signal } from '../core/dom';
import { EXAMPLES } from './examples';
import type { Mode } from './mode';

export interface LibItem {
  id: string; name: string; description: string; category: string; mode: Mode; code: string;
  fav: boolean; created: number; updated: number; example?: boolean;
}

class Library {
  readonly changed = new Signal();
  private items: LibItem[];

  constructor() {
    const stored = load<LibItem[] | null>('library', null);
    this.items = stored ?? this.examples();
    if (!stored) save('library', this.items);
  }
  private examples(): LibItem[] {
    const now = Date.now();
    return EXAMPLES.map((e) => ({ ...e, fav: false, created: now, updated: now, example: true }));
  }
  private commit(items: LibItem[]): void {
    this.items = items;
    save('library', items);
    this.changed.emit();
  }

  all(): LibItem[] { return this.items; }
  get(id: string): LibItem | undefined { return this.items.find((i) => i.id === id); }
  add(i: Pick<LibItem, 'name' | 'mode' | 'code'> & Partial<LibItem>): LibItem {
    const now = Date.now();
    const item: LibItem = { description: '', category: 'Sin categoría', ...i, fav: false, created: now, updated: now, id: crypto.randomUUID().slice(0, 8), example: false };
    this.commit([item, ...this.items]);
    return item;
  }
  update(id: string, patch: Partial<LibItem>): void {
    const touched = 'code' in patch || 'name' in patch;
    this.commit(this.items.map((i) => (i.id === id ? { ...i, ...patch, id, updated: touched ? Date.now() : i.updated } : i)));
  }
  /** Cambia el identificador de un elemento recién creado. */
  adopt(id: string, next: string): void { this.commit(this.items.map((i) => (i.id === id ? { ...i, id: next } : i))); }
  remove(id: string): void { this.commit(this.items.filter((i) => i.id !== id)); }
  duplicate(id: string): LibItem | undefined {
    const i = this.get(id);
    return i && this.add({ ...i, name: `${i.name} (copia)` });
  }
  restoreExamples(): void {
    const ids = new Set(EXAMPLES.map((e) => e.id));
    this.commit([...this.items.filter((i) => !ids.has(i.id)), ...this.examples()]);
  }
}
export const library = new Library();
