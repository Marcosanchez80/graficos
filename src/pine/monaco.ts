// Monaco en español con el lenguaje Pine. El idioma debe importarse antes que el editor.
import 'monaco-editor/nls/lang/es';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import catalog from './catalog.json';

self.MonacoEnvironment = { getWorker: (_id, label) => (label === 'javascript' || label === 'typescript' ? new TsWorker() : new EditorWorker()) };

/** nombre → [implementado por PineTS, es función, descripción], de la documentación de PineTS 0.13.1. */
export const CATALOG = catalog as unknown as Record<string, [0 | 1, 0 | 1, string]>;

const KEYWORDS = ['if', 'else', 'for', 'to', 'by', 'in', 'while', 'switch', 'break', 'continue', 'return', 'and', 'or', 'not', 'var', 'varip', 'import', 'export', 'method', 'type', 'enum', 'true', 'false', 'na', 'as'];
const TYPES = ['int', 'float', 'bool', 'string', 'color', 'series', 'simple', 'const', 'input', 'array', 'matrix', 'map', 'line', 'label', 'box', 'table', 'polyline', 'linefill', 'void'];
const BUILTINS = ['open', 'high', 'low', 'close', 'volume', 'time', 'time_close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'bar_index', 'last_bar_index', 'year', 'month', 'dayofmonth', 'dayofweek', 'hour', 'minute', 'second', 'timenow'];
const FUNCS = ['indicator', 'strategy', 'library', 'plot', 'plotshape', 'plotchar', 'plotarrow', 'plotcandle', 'plotbar', 'hline', 'fill', 'bgcolor', 'barcolor', 'alert', 'alertcondition', 'nz', 'fixnan', 'timestamp', 'max_bars_back'];

monaco.languages.register({ id: 'pine', extensions: ['.pine'] });
monaco.languages.setLanguageConfiguration('pine', {
  comments: { lineComment: '//' },
  brackets: [['(', ')'], ['[', ']']],
  autoClosingPairs: [{ open: '(', close: ')' }, { open: '[', close: ']' }, { open: '"', close: '"', notIn: ['string', 'comment'] }, { open: "'", close: "'", notIn: ['string', 'comment'] }],
  indentationRules: { increaseIndentPattern: /(=>\s*$|^\s*(if|else|for|while|switch)\b(?!.*=>.*\S).*$)/, decreaseIndentPattern: /^\s*else\b/ },
});
monaco.languages.setMonarchTokensProvider('pine', {
  keywords: KEYWORDS, types: TYPES, builtins: BUILTINS, funcs: FUNCS,
  tokenizer: {
    root: [
      [/\/\/\s*@\w+.*$/, 'annotation'],
      [/\/\/.*$/, 'comment'],
      [/#[0-9a-fA-F]{6,8}\b/, 'number.hex'],
      [/\d+(\.\d+)?([eE][+-]?\d+)?/, 'number'],
      [/"/, { token: 'string', next: '@dq' }],
      [/'/, { token: 'string', next: '@sq' }],
      [/\b(ta|math|str|color|input|request|strategy|array|matrix|map|line|label|box|table|polyline|linefill|syminfo|timeframe|barstate|session|ticker|chart|plot|shape|location|size|position|format|display|extend|xloc|yloc|alert|barmerge|currency|scale|order|runtime|log|font|text|hline|adjustment|dayofweek)(\.)([a-zA-Z_]\w*)/, ['type', 'delimiter', 'support.function']],
      [/[a-zA-Z_]\w*/, { cases: { '@keywords': 'keyword', '@builtins': 'variable.predefined', '@funcs': 'support.function', '@types': 'type', '@default': 'identifier' } }],
      [/[=!<>:+\-*/%?]+/, 'operator'],
    ],
    dq: [[/[^"\\]+/, 'string'], [/\\./, 'string.escape'], [/"/, { token: 'string', next: '@pop' }], [/$/, { token: '', next: '@pop' }]],
    sq: [[/[^'\\]+/, 'string'], [/\\./, 'string.escape'], [/'/, { token: 'string', next: '@pop' }], [/$/, { token: '', next: '@pop' }]],
  },
} as monaco.languages.IMonarchLanguage);

monaco.languages.registerCompletionItemProvider('pine', {
  triggerCharacters: ['.'],
  provideCompletionItems(model, pos) {
    const before = model.getLineContent(pos.lineNumber).slice(0, pos.column - 1);
    const [, ns, word] = /(?:\b([a-z_]+)\.)?([a-zA-Z_]\w*)?$/.exec(before) ?? [];
    const range = new monaco.Range(pos.lineNumber, pos.column - (word?.length ?? 0), pos.lineNumber, pos.column);
    const K = monaco.languages.CompletionItemKind;
    const out: monaco.languages.CompletionItem[] = [];
    const add = (label: string, fn: boolean, detail: string, kind: monaco.languages.CompletionItemKind) => out.push({
      label, range, kind, detail, insertText: fn ? `${label}($0)` : label,
      insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
    });
    const spaces = new Set<string>();
    for (const [name, [ok, fn, text]] of Object.entries(CATALOG)) {
      const i = name.indexOf('.');
      if (i > 0) spaces.add(name.slice(0, i));
      const note = ok ? text : `${text} (PineTS no lo implementa)`;
      if (ns ? i > 0 && name.slice(0, i) === ns : i < 0) add(ns ? name.slice(i + 1) : name, !!fn, note, fn ? K.Function : K.Constant);
    }
    if (!ns) {
      KEYWORDS.forEach((k) => add(k, false, 'palabra clave', K.Keyword));
      BUILTINS.forEach((k) => add(k, false, 'variable', K.Variable));
      FUNCS.forEach((k) => add(k, true, 'función', K.Function));
      spaces.forEach((k) => add(k, false, 'grupo', K.Module));
      for (const m of new Set(model.getValue().match(/\b[a-zA-Z_]\w{2,}\b/g))) if (!CATALOG[m] && !KEYWORDS.includes(m)) add(m, false, 'en este script', K.Text);
    }
    const seen = new Set<string>();
    return { suggestions: out.filter((s) => !seen.has(s.label as string) && seen.add(s.label as string)) };
  },
});
monaco.languages.registerHoverProvider('pine', {
  provideHover(model, pos) {
    const line = model.getLineContent(pos.lineNumber);
    for (const m of line.matchAll(/[a-z_]+(?:\.\w+)?/gi)) {
      if (pos.column - 1 < m.index || pos.column - 1 > m.index + m[0].length) continue;
      const c = CATALOG[m[0]];
      if (c) return { contents: [{ value: `**${m[0]}**  \n${c[2]}${c[0] ? '' : '  \n_PineTS no lo implementa._'}` }] };
    }
    return null;
  },
});

// Los globales de PineTS no existen para el servicio de JavaScript: sin esto marcaría errores falsos.
monaco.typescript.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });

const rules: monaco.editor.ITokenThemeRule[] = [
  { token: 'annotation', foreground: 'c792ea' }, { token: 'support.function', foreground: '4fc1ff' }, { token: 'variable.predefined', foreground: 'f78c6c' },
];
monaco.editor.defineTheme('gl-dark', { base: 'vs-dark', inherit: true, rules, colors: { 'editor.background': '#12161f', 'editorGutter.background': '#12161f' } });
monaco.editor.defineTheme('gl-light', { base: 'vs', inherit: true, rules: [{ token: 'annotation', foreground: '7b1fa2' }, { token: 'support.function', foreground: '0060a8' }, { token: 'variable.predefined', foreground: 'b5470c' }], colors: {} });

export { monaco };
