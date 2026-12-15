import { StateEffect, StateField, Facet } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';

// Only whole top-level blocks can be folded. Expanding on edits, search jumps
// and mode changes prevents invisible edits or selections in hidden content.
export const foldSection = StateEffect.define();
export const folds = StateField.define({
  create: () => [],
  update(value, transaction) {
    if (transaction.docChanged) return [];
    for (const effect of transaction.effects) {
      if (!effect.is(foldSection)) continue;
      const range = effect.value;
      if (!range) return [];
      if (value.some(item => item.start === range.start)) return value.filter(item => item.start !== range.start);
      return [...value.filter(item => item.end <= range.start || item.start >= range.end), range];
    }
    if (!transaction.selection || !value.length) return value;
    return value.filter(item => transaction.selection.ranges.every(r => r.to < item.from || r.from > item.to));
  }
});

export function toggleSection(view, lineNumber) {
  if (view.dom.dataset.inkstoneLayout !== 'typeset') return false;
  const doc = view.state.doc;
  const line = doc.line(lineNumber);
  const heading = /^ {0,3}(#{1,6})\s/.exec(line.text);
  if (!heading) return false;
  const sections = view.state.facet(sectionRanges);
  const range = sections?.(view.state, lineNumber);
  if (!range) return false;
  view.dispatch({ selection: { anchor: line.from }, effects: foldSection.of(range) });
  return true;
}

export const sectionRanges = Facet.define({ combine: sources => sources[0] });
export function sectionRange(doc, tokens, number) {
  const headings = tokens.filter(t => t.level === 0 && t.type === 'heading_open' && t.map);
  const heading = headings.find(t => t.map[0] === number-1);
  if (!heading) return null;
  const next = headings.find(t => t.map[0] > heading.map[0] && t.tag <= heading.tag);
  const start = heading.map[1], end = next?.map[0] ?? doc.lines;
  if (start >= end || doc.line(start+1).from >= doc.line(end).to) return null;
  return { start, end, from: doc.line(start+1).from, to: doc.line(end).to };
}

class Summary extends WidgetType {
  constructor(range) { super(); this.range = range; }
  eq(other) { return this.range.start === other.range.start && this.range.end === other.range.end; }
  toDOM(view) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'section-summary';
    button.textContent = `展开折叠的 ${this.range.end-this.range.start} 行`;
    button.onclick = () => {
      view.dispatch({ effects: foldSection.of(this.range) });
      view.focus();
    };
    return button;
  }
}
export function foldDecorations(ranges) {
  return ranges.map(range => Decoration.replace({ widget: new Summary(range), block: true }).range(range.from, range.to));
}
