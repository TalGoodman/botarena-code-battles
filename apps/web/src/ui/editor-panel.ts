/**
 * CodeMirror 6 BotScript editor panel.
 *
 * - Custom BotScript language (StreamLanguage) for syntax highlighting.
 * - Live compile diagnostics via @botarena/lang, debounced by the linter's
 *   `delay`, rendered as gutter markers + a diagnostics list (1-based line:col).
 * - Emits every document change (synchronous) and the latest diagnostics
 *   (after the debounce) so the app can gate "Run match" on validity.
 */
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  drawSelection,
  rectangularSelection,
} from '@codemirror/view';
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  HighlightStyle,
  language,
} from '@codemirror/language';
import { linter, lintGutter, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { tags } from '@lezer/highlight';
import { botScriptLanguage } from '../botscript/language.js';
import { analyzeSource, diagnosticRange, formatDiagnostic } from '../botscript/diagnostics.js';
import type { BotDiagnostic } from '../botscript/diagnostics.js';

/** Dark syntax palette (One-Dark-ish) applied on top of the CM base theme. */
const botScriptHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: '#c678dd' },
  { tag: tags.bool, color: '#d19a66' },
  { tag: tags.number, color: '#98c379' },
  { tag: tags.lineComment, color: '#7f848e', fontStyle: 'italic' },
  { tag: tags.standard(tags.function(tags.variableName)), color: '#61afef' },
  { tag: tags.operator, color: '#56b6c2' },
  { tag: tags.punctuation, color: '#abb2bf' },
  { tag: tags.variableName, color: '#e06c75' },
  { tag: tags.standard(tags.variableName), color: '#e06c75' },
]);

export interface EditorPanelOptions {
  /** Element that receives the CodeMirror instance. */
  host: HTMLElement;
  /** Element that receives the diagnostics list. */
  diagnosticsHost: HTMLElement;
  initialSource: string;
  /** Called synchronously on every document change with the new source. */
  onDocChange?: (source: string) => void;
  /** Called (debounced) whenever the diagnostic set changes. */
  onDiagnostics?: (diagnostics: BotDiagnostic[]) => void;
}

export interface EditorPanel {
  view: EditorView;
  getSource(): string;
  setSource(source: string): void;
  /** Current diagnostics for the active document. */
  getDiagnostics(): BotDiagnostic[];
  focus(): void;
  destroy(): void;
}

export function createEditorPanel(opts: EditorPanelOptions): EditorPanel {
  let latest: BotDiagnostic[] = [];

  const renderDiagnostics = (diags: BotDiagnostic[]): void => {
    latest = diags;
    opts.diagnosticsHost.textContent = '';
    if (diags.length === 0) {
      const ok = document.createElement('div');
      ok.className = 'diagnostics-ok';
      ok.textContent = '✓ No diagnostics — bot compiles.';
      opts.diagnosticsHost.appendChild(ok);
      return;
    }
    for (const d of diags) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'diagnostic-row';
      row.title = formatDiagnostic(d);
      const pos = document.createElement('span');
      pos.className = 'diagnostic-pos';
      pos.textContent = `${d.line}:${d.column}`;
      const code = document.createElement('span');
      code.className = 'diagnostic-code';
      code.textContent = d.code;
      const msg = document.createElement('span');
      msg.className = 'diagnostic-msg';
      msg.textContent = `${d.name} — ${d.message}`;
      row.append(pos, code, msg);
      row.addEventListener('click', () => {
        const range = diagnosticRange(view.state.doc.toString(), d);
        if (range) {
          view.focus();
          view.dispatch({
            selection: { anchor: range.from },
            scrollIntoView: true,
          });
        }
      });
      opts.diagnosticsHost.appendChild(row);
    }
  };

  const view = new EditorView({
    state: EditorState.create({
      doc: opts.initialSource,
      extensions: [
        language.of(botScriptLanguage),
        lineNumbers(),
        highlightActiveLine(),
        drawSelection(),
        rectangularSelection(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        syntaxHighlighting(botScriptHighlight),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            opts.onDocChange?.(update.state.doc.toString());
          }
        }),
        lintGutter(),
        linter((v) => {
          const source = v.state.doc.toString();
          const analysis = analyzeSource(source);
          const markers: CmDiagnostic[] = [];
          for (const d of analysis.diagnostics) {
            const r = diagnosticRange(source, d);
            if (r) {
              markers.push({
                from: r.from,
                to: r.to,
                severity: 'error',
                message: `${d.code} ${d.name}: ${d.message}`,
                source: 'botscript',
              });
            }
          }
          renderDiagnostics(analysis.diagnostics);
          opts.onDiagnostics?.(analysis.diagnostics);
          return markers;
        }, { delay: 250 }),
      ],
    }),
    parent: opts.host,
  });

  // Initial diagnostics render (linter runs async; render once now too).
  renderDiagnostics(analyzeSource(opts.initialSource).diagnostics);
  opts.onDiagnostics?.(analyzeSource(opts.initialSource).diagnostics);

  return {
    view,
    getSource: () => view.state.doc.toString(),
    setSource(source) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: source },
      });
    },
    getDiagnostics: () => latest,
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}