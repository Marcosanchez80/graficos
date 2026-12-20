// Panel «Mis indicadores».
import { ask, download, h, icon, pickFile, promptFields } from '../core/dom';
import { toast } from '../app';
import { when } from '../core/format';
import { addFromLibrary, openInEditor } from '../pine/editor';
import { library, type LibItem } from '../pine/library';
import { MODE_LABEL, pineVersion } from '../pine/mode';

const $q = h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar en Mis indicadores' });
const $cat = h('select', { 'aria-label': 'Categoría' });
const $list = h('div', { class: 'gl-scroll' });
const ALL = 'Todas';
const FAV = 'Favoritos';

const link = (text: string, fn: () => unknown) => h('button', { class: 'gl-link', type: 'button', onclick: () => void fn() }, text);

async function edit(i: LibItem): Promise<void> {
  const r = await promptFields('Datos del indicador', [{ key: 'name', label: 'Nombre', value: i.name }, { key: 'category', label: 'Categoría', value: i.category }, { key: 'description', label: 'Descripción', value: i.description }]);
  if (r) library.update(i.id, { name: r.name || i.name, category: r.category || 'Sin categoría', description: r.description });
}

function card(i: LibItem): HTMLElement {
  return h('article', { class: 'gl-card' },
    h('header', {},
      h('button', { class: `gl-star${i.fav ? ' on' : ''}`, type: 'button', title: 'Favorito', 'aria-label': `Favorito ${i.name}`, 'aria-pressed': String(i.fav), onclick: () => library.update(i.id, { fav: !i.fav }) }, icon('star', 15)),
      h('b', {}, i.name)),
    i.description ? h('p', {}, i.description) : null,
    h('small', {}, `${i.category} · ${MODE_LABEL[i.mode]}${i.example ? ' · ejemplo' : ''} · creado ${when(i.created)}, modificado ${when(i.updated)}`),
    h('footer', {}, h('button', { class: 'gl-btn primary', type: 'button', onclick: () => void addFromLibrary(i) }, 'Al gráfico'),
      link('Editar', () => openInEditor(i)), link('Datos', () => edit(i)), link('Duplicar', () => library.duplicate(i.id)),
      link('Exportar', () => download(`${i.name.replace(/[\\/:*?"<>|]+/g, '-')}.${i.mode === 'pine' ? 'pine' : 'js'}`, i.code)),
      link('Eliminar', async () => { if (await ask('Eliminar indicador', `¿Eliminar «${i.name}» de la biblioteca? Las copias que estén en un gráfico siguen ahí.`, 'Eliminar', { danger: true })) library.remove(i.id); })));
}

function draw(): void {
  const cats = [ALL, FAV, ...new Set(library.all().map((i) => i.category))];
  const cur = cats.includes($cat.value) ? $cat.value : ALL;
  $cat.replaceChildren(...cats.map((c) => h('option', { value: c, selected: c === cur }, c)));
  const q = $q.value.trim().toLowerCase();
  const list = library.all()
    .filter((i) => (cur === ALL || (cur === FAV ? i.fav : i.category === cur)) && `${i.name} ${i.description} ${i.category}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.fav) - Number(a.fav));
  $list.replaceChildren(...(list.length ? list.map(card) : [h('p', { class: 'gl-muted pad' }, 'Nada coincide con la búsqueda.')]));
}
$q.addEventListener('input', draw);
$cat.addEventListener('change', draw);

async function importFile(): Promise<void> {
  const f = await pickFile('.pine,.js,.txt');
  if (!f) return;
  const code = (await f.text()).replace(/\r\n/g, '\n');
  const i = library.add({ name: f.name.replace(/\.(pine|js|txt)$/i, ''), code, mode: pineVersion(code) !== null || /\.pine$/i.test(f.name) ? 'pine' : 'pinets' });
  toast(`«${i.name}» importado`, 'success');
}

export const $library = h('section', { class: 'gl-panel', 'aria-label': 'Mis indicadores' },
  h('div', { class: 'gl-panelbar' }, $q, $cat),
  h('div', { class: 'gl-panelbar' }, h('button', { class: 'gl-btn', type: 'button', onclick: () => void importFile() }, 'Importar .pine o .js'),
    h('button', { class: 'gl-btn', type: 'button', title: 'Vuelve a poner los ejemplos originales', onclick: () => { library.restoreExamples(); toast('Ejemplos restaurados', 'success'); } }, 'Restaurar ejemplos')),
  $list);
library.changed.on(draw);
draw();
