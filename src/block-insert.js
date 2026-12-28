// Locate the Markdown block around the caret and create the edit that inserts
// a fresh empty paragraph directly before or after that whole block.
// Deliberately line-based: it works on the editor's LF source text and keeps
// offsets stable for CodeMirror positions.

const FENCE_OPEN = /^([ \t>]*)(`{3,}|~{3,})([^\n]*)$/;
const MATH_OPEN = /^[ \t>]*\$\$[ \t]*$/;
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+/;
const HEADING = /^[ \t]{0,3}#{1,6}[ \t]+/;
const HR = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^[ \t]*>/;

function splitLines(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const index = text.indexOf('\n', start);
    if (index < 0) { lines.push({ start, end: text.length, text: text.slice(start) }); break; }
    lines.push({ start, end: index, text: text.slice(start, index) });
    start = index + 1;
  }
  return lines;
}

function lineIndexAt(lines, caret) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (caret <= line.end) return i;
  }
  return lines.length - 1;
}

function fenceKind(line) {
  if (MATH_OPEN.test(line.text)) return 'math';
  const match = FENCE_OPEN.exec(line.text);
  return match ? 'code' : null;
}

/** Scan a fenced code or $$ math block starting at line `index`. */
function scanFence(lines, index, kind) {
  const open = lines[index];
  const marker = kind === 'math' ? '$$' : FENCE_OPEN.exec(open.text)[2];
  const char = marker[0];
  let end = open.end;
  for (let i = index + 1; i < lines.length; i++) {
    const text = lines[i].text;
    end = lines[i].end;
    if (kind === 'math') {
      if (MATH_OPEN.test(text)) break;
    } else {
      const close = new RegExp(`^[ \\t>]*${char}{${marker.length},}[ \\t]*$`);
      if (close.test(text)) break;
    }
  }
  return { start: open.start, end, kind };
}

function startsBlock(line) {
  return FENCE_OPEN.test(line.text) || MATH_OPEN.test(line.text) || LIST_ITEM.test(line.text)
    || HEADING.test(line.text) || QUOTE.test(line.text) || HR.test(line.text);
}

/**
 * @param {string} text LF source
 * @param {number} caret caret offset (clamped to the text)
 * @returns {{start:number,end:number,kind:string}}
 */
export function blockBoundsAt(text, caret) {
  const source = String(text ?? '');
  const position = Math.max(0, Math.min(Number(caret) || 0, source.length));
  const lines = splitLines(source);
  const current = lineIndexAt(lines, position);

  // YAML front matter at the very start of the document.
  if (lines.length > 2 && /^---[ \t]*$/.test(lines[0].text) && lines[1].text.trim() && lines[1].text.includes(':')) {
    for (let i = 1; i < lines.length; i++) {
      if (/^---[ \t]*$/.test(lines[i].text)) {
        if (current <= i) return { start: lines[0].start, end: lines[i].end, kind: 'yaml' };
        break;
      }
    }
  }

  // Fenced code / math blocks anywhere; a caret inside the opening line also
  // belongs to the block.
  for (let i = 0; i < lines.length; i++) {
    const kind = fenceKind(lines[i]);
    if (!kind) continue;
    const block = scanFence(lines, i, kind);
    const endLine = Math.max(i, lines.findIndex(line => line.end >= block.end));
    if (current === i || (current > i && current <= endLine)) return block;
    i = endLine;
  }

  const line = lines[current];
  if (!line.text.trim()) {
    return { start: line.start, end: line.end, kind: 'blank' };
  }

  if (HEADING.test(line.text) || HR.test(line.text)) {
    return { start: line.start, end: line.end, kind: HEADING.test(line.text) ? 'heading' : 'rule' };
  }

  // Table: contiguous lines containing a pipe; include header + delimiter.
  if (line.text.includes('|')) {
    let top = current;
    while (top > 0 && lines[top - 1].text.includes('|') && lines[top - 1].text.trim()) top--;
    let bottom = current;
    while (bottom + 1 < lines.length && lines[bottom + 1].text.includes('|') && lines[bottom + 1].text.trim()) bottom++;
    if (bottom > top || /^\s*\|?[\s:-]+\|/.test(line.text)) {
      return { start: lines[top].start, end: lines[bottom].end, kind: 'table' };
    }
  }

  if (QUOTE.test(line.text)) {
    let top = current;
    while (top > 0 && QUOTE.test(lines[top - 1].text)) top--;
    let bottom = current;
    while (bottom + 1 < lines.length && QUOTE.test(lines[bottom + 1].text)) bottom++;
    return { start: lines[top].start, end: lines[bottom].end, kind: 'quote' };
  }

  const list = LIST_ITEM.exec(line.text);
  if (list) {
    const indent = list[1].length;
    let top = current;
    while (top > 0) {
      const previous = lines[top - 1];
      if (!previous.text.trim()) break;
      const prevList = LIST_ITEM.exec(previous.text);
      const leading = /^[ \t]*/.exec(previous.text)[0].length;
      if (!prevList && leading < indent) break;
      if (prevList && prevList[1].length > indent) { top--; continue; }
      if (prevList && prevList[1].length === indent) { top--; continue; }
      if (leading > indent) { top--; continue; }
      break;
    }
    let bottom = current;
    while (bottom + 1 < lines.length) {
      const next = lines[bottom + 1];
      if (!next.text.trim()) break;
      const nextList = LIST_ITEM.exec(next.text);
      const leading = /^[ \t]*/.exec(next.text)[0].length;
      if (nextList) {
        if (nextList[1].length < indent) break;
        bottom++;
        continue;
      }
      if (leading > indent) { bottom++; continue; }
      break;
    }
    return { start: lines[top].start, end: lines[bottom].end, kind: 'list' };
  }

  // Ordinary paragraph: contiguous non-blank lines that do not start a new
  // block construct.
  let top = current;
  while (top > 0 && lines[top - 1].text.trim() && !startsBlock(lines[top - 1])) top--;
  let bottom = current;
  while (bottom + 1 < lines.length && lines[bottom + 1].text.trim() && !startsBlock(lines[bottom + 1])) bottom++;
  return { start: lines[top].start, end: lines[bottom].end, kind: 'paragraph' };
}

/**
 * Build one CodeMirror change plus the resulting caret offset. `before` inserts
 * two line breaks at the block start and places the caret on the new empty line;
 * `after` inserts them at the block end and places the caret on the line after it.
 */
export function insertParagraphEdit(text, caret, direction) {
  const source = String(text ?? '');
  const position = Math.max(0, Math.min(Number(caret) || 0, source.length));
  const bounds = blockBoundsAt(source, position);
  if (direction === 'before') {
    return { from: bounds.start, to: bounds.start, insert: '\n\n', caret: bounds.start };
  }
  const at = bounds.end;
  return { from: at, to: at, insert: '\n\n', caret: at + 2 };
}

export function applyInsertParagraph(text, caret, direction) {
  const edit = insertParagraphEdit(text, caret, direction);
  const next = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  return { text: next, caret: edit.caret, ...edit };
}
