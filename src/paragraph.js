import { StateEffect } from '@codemirror/state';
import { ViewPlugin, keymap } from '@codemirror/view';
import { invertedEffects, isolateHistory } from '@codemirror/commands';

// Ordinary change mapping cannot follow a range that was removed from one
// paragraph and inserted into another. Retain the move on the undo stack too.
const moved = StateEffect.define();
export function movedParagraphRange(update, anchor) {
  if (update.transactions.length !== 1) return null;
  const ranges = update.transactions[0].effects.find(effect => effect.is(moved))?.value;
  const range = ranges?.find(item => item.from <= anchor.from && item.to >= anchor.to);
  return range ? { from: anchor.from + range.shift, to: anchor.to + range.shift } : null;
}
const restoreMoves = invertedEffects.of(tr => {
  const ranges = tr.effects.find(effect => effect.is(moved))?.value;
  if (!ranges) return [];
  const inverse = ranges.map(({ from, to, shift }) => ({ from: from + shift, to: to + shift, shift: -shift }));
  return [moved.of(inverse)];
});

// Resolve only complete, top-level prose paragraphs from the same token map
// used for live preview. A reference definition may not have its own token,
// so even two consecutive tokens must be separated by blank lines alone.
export function paragraphRanges(doc, tokens) {
  const blocks = [];
  let group = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'paragraph_open' || token.level !== 0 || token.hidden || !token.map) continue;
    const inline = tokens[i + 1];
    if (inline?.type !== 'inline' || tokens[i + 2]?.type !== 'paragraph_close' ||
        inline.children?.some(child => /^(?:html|image|code|math|footnote)/.test(child.type))) continue;
    const [start, end] = token.map;
    if (start < 0 || end <= start || end > doc.lines ||
        (start && doc.line(start).text.trim()) || (end < doc.lines && doc.line(end + 1).text.trim())) continue;
    const first = doc.line(start + 1);
    const from = first.from + (start === 0 && first.text.startsWith('\uFEFF') ? 1 : 0);
    const to = doc.line(end).to;
    const source = doc.sliceString(from, to);
    if (!source.trim() || /^[ \t]/m.test(source) || /^\[toc\]\s*$/im.test(source)) continue;
    const previous = blocks.at(-1);
    if (!previous || previous.to >= from || !/^\n(?:[ \t]*\n)+$/.test(doc.sliceString(previous.to, from))) group++;
    blocks.push({ from, to, group });
  }
  return blocks;
}

// Rotate paragraph bodies, leaving every separator, BOM and final newline
// in place. One isolated transaction also restores the old caret on undo.
export function paragraphTransaction(state, blocks, source, target) {
  const { doc, selection } = state;
  const a = blocks[source], b = blocks[target];
  if (!a || !b || source === target || a.group !== b.group || state.readOnly ||
      selection.ranges.length !== 1 || !selection.main.empty) return null;
  const changes = [], relocations = [];
  const direction = Math.sign(target - source);
  let delta = 0, anchor;
  const low = Math.min(source, target), high = Math.max(source, target);
  for (let i = low; i <= high; i++) {
    const { from, to } = blocks[i];
    const replacement = blocks[i === target ? source : i + direction];
    const insert = doc.slice(replacement.from, replacement.to);
    const shift = from + delta - replacement.from;
    relocations.push({ ...replacement, shift });
    if (i === target) anchor = Math.max(a.from, Math.min(a.to, selection.main.head)) + shift;
    delta += insert.length - (to - from);
    if (!doc.slice(from, to).eq(insert)) changes.push({ from, to, insert });
  }
  if (!changes.length) return null;
  return { changes, selection: { anchor }, effects: moved.of(relocations), userEvent: 'move.paragraph',
    annotations: isolateHistory.of('full'), scrollIntoView: true };
}

const controllers = new WeakMap();
export function moveParagraph(view, direction) {
  const controller = controllers.get(view);
  if (!controller?.enabled() || ![-1, 1].includes(direction)) return false;
  const { doc, selection } = view.state;
  const head = selection.main.head || (doc.sliceString(0, 1) === '\uFEFF' ? 1 : 0);
  const blocks = controller.blocks();
  const index = blocks.findIndex(range => range.from <= head && head <= range.to);
  return controller.commit(index, index + direction);
}

export function paragraphMoves(getTokens) {
  return [
    restoreMoves,
    ViewPlugin.define(view => new ParagraphControls(view, getTokens)),
    keymap.of([
      { key: 'Mod-Alt-Shift-ArrowUp', run: view => moveParagraph(view, -1) },
      { key: 'Mod-Alt-Shift-ArrowDown', run: view => moveParagraph(view, 1) }
    ])
  ];
}

class ParagraphControls {
  constructor(view, getTokens) {
    this.view = view;
    this.getTokens = getTokens;
    controllers.set(view, this);
    const handle = this.handle = document.createElement('div');
    handle.className = 'paragraph-grip';
    handle.title = '拖到相邻正文段落移动 · ' + (/Mac/.test(navigator.platform) ? '⌘⌥⇧' : 'Ctrl+Alt+Shift+') + '↑ / ↓';
    handle.setAttribute('aria-hidden', 'true');
    const guide = this.guide = document.createElement('div');
    guide.className = 'paragraph-guide';
    handle.hidden = guide.hidden = true;
    // Keep both controls outside contentDOM, where extra text/markup would
    // interfere with source offsets, selection and input method handling.
    view.dom.append(handle, guide);
    this.listeners = new AbortController();
    const listen = (node, type, fn) => node.addEventListener(type, fn, { signal: this.listeners.signal });
    listen(view.dom, 'pointermove', event => this.hover(event));
    listen(view.dom, 'pointerleave', () => { if (!this.drag) this.reset(); });
    listen(view.dom, 'compositionstart', () => this.reset());
    listen(view.scrollDOM, 'scroll', () => this.reset());
    listen(handle, 'pointerdown', event => this.start(event));
    listen(handle, 'pointermove', event => this.drop(event, false));
    listen(handle, 'pointerup', event => this.drop(event, true));
    listen(handle, 'lostpointercapture', () => this.reset());
    listen(handle, 'pointercancel', () => this.reset());
  }

  enabled() {
    const { view } = this;
    return document.documentElement.dataset.paragraphMoves === 'on' && view.dom.isConnected &&
      view.dom.dataset.inkstoneLayout === 'typeset' && !view.composing && !view.compositionStarted &&
      !view.state.readOnly && view.state.selection.ranges.length === 1 && view.state.selection.main.empty &&
      !view.dom.closest('[inert]') && !view.dom.querySelector('.table-cell-editor') && !document.querySelector('dialog[open]');
  }

  blocks() {
    const { state } = this.view;
    if (state.doc !== this.doc) {
      this.ranges = paragraphRanges(state.doc, this.getTokens(state));
      this.doc = state.doc;
    }
    return this.ranges;
  }

  // Widget metadata is maintained by MarkdownWidget.updateDOM. Only trust the
  // editor's own direct children, never a .cm-line inside rendered user HTML.
  resolve(node) {
    const { view } = this;
    while (node && node.parentElement !== view.contentDOM) node = node.parentElement;
    if (!node) return null;
    let pos;
    if (node.classList.contains('md-widget') && node._inkstone) {
      const { from, to, source } = node._inkstone;
      if (view.state.doc.sliceString(from, to) !== source) return null;
      pos = from;
    } else if (node.classList.contains('cm-line')) pos = view.posAtDOM(node, 0);
    else return null;
    if (pos === 0 && view.state.doc.sliceString(0, 1) === '\uFEFF') pos++;
    const blocks = this.blocks();
    const index = blocks.findIndex(range => range.from <= pos && pos <= range.to);
    if (index < 0) return null;
    const { group } = blocks[index];
    if (blocks[index - 1]?.group !== group && blocks[index + 1]?.group !== group) return null;
    return { node, index, group };
  }

  hover(event) {
    if (this.drag || event.target === this.handle) return;
    if (event.buttons || event.pointerType === 'touch' || !this.enabled()) return this.reset();
    if (this.item?.node.contains(event.target)) return;
    const item = this.resolve(event.target);
    if (!item) {
      // Allow crossing the small gap between prose and the margin grip.
      if (this.item && event.target === this.view.contentDOM) {
        const bounds = this.handle.getBoundingClientRect();
        if (event.clientY >= bounds.top && event.clientY <= bounds.bottom) return;
      }
      return this.reset();
    }
    this.item = item;
    const rect = item.node.getBoundingClientRect(), editor = this.view.dom.getBoundingClientRect();
    this.handle.style.left = Math.max(0, rect.left - editor.left - 24) + 'px';
    this.handle.style.top = (rect.top - editor.top) + 'px';
    this.handle.hidden = false;
  }

  start(event) {
    if (event.button !== 0 || !event.isPrimary || !this.item || !this.enabled()) return;
    event.preventDefault();
    const listeners = new AbortController();
    this.drag = { ...this.item, id: event.pointerId, state: this.view.state, listeners };
    window.addEventListener('blur', () => this.reset(), { signal: listeners.signal });
    window.addEventListener('keydown', event => { if (event.key === 'Escape') this.reset(); }, { signal: listeners.signal });
    this.handle.setPointerCapture(event.pointerId);
    this.handle.classList.add('dragging');
  }

  drop(event, finish) {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    if (!this.enabled() || drag.state !== this.view.state || !drag.node.isConnected) return this.reset();
    const { clientX: x, clientY: y } = event;
    const viewport = this.view.scrollDOM.getBoundingClientRect();
    const within = x >= viewport.left && x < viewport.right && y >= viewport.top && y < viewport.bottom;
    const source = drag.node.getBoundingClientRect();
    const item = within && this.resolve(document.elementFromPoint(Math.max(x, source.left + 4), y));
    const valid = item && item.group === drag.group && item.index !== drag.index;
    if (finish) {
      this.reset();
      if (valid) this.commit(drag.index, item.index);
    } else if (valid) {
      const rect = item.node.getBoundingClientRect(), editor = this.view.dom.getBoundingClientRect();
      const before = item.index < drag.index;
      const block = this.blocks()[item.index];
      // An active, multi-line paragraph spans several CodeMirror line nodes.
      const bounds = item.node._inkstone ? rect : this.view.coordsAtPos(before ? block.from : block.to) || rect;
      const edge = before ? bounds.top : bounds.bottom;
      this.guide.style.left = (rect.left - editor.left) + 'px';
      this.guide.style.top = (edge - editor.top) + 'px';
      this.guide.style.width = rect.width + 'px';
      this.guide.hidden = false;
    } else this.guide.hidden = true;
  }

  commit(source, target) {
    const spec = paragraphTransaction(this.view.state, this.blocks(), source, target);
    if (!spec) return false;
    this.view.dispatch(spec);
    this.view.focus();
    return true;
  }

  update(update) {
    if (update.docChanged || update.selectionSet || update.geometryChanged || update.viewportChanged) this.reset();
  }

  reset() {
    if (!this.item && !this.drag) return;
    const drag = this.drag;
    this.drag = this.item = null;
    drag?.listeners.abort();
    if (drag && this.handle.hasPointerCapture(drag.id)) this.handle.releasePointerCapture(drag.id);
    this.handle.classList.remove('dragging');
    this.handle.hidden = this.guide.hidden = true;
  }

  destroy() {
    this.listeners.abort();
    this.reset();
    this.handle.remove();
    this.guide.remove();
    controllers.delete(this.view);
  }
}
