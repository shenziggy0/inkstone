// Auto-pairing for Typora's "Auto pair common Markdown syntax" preference.
// Pure edit computation so the rules can be unit-tested without CodeMirror's DOM view.

export const MARKDOWN_PAIR_TOKENS = Object.freeze(['*', '_', '`', '~', '$']);

const isWordChar = char => !!char && /[A-Za-z0-9\u0080-\uffff]/.test(char);

/**
 * Compute the replacement for typing `token` into `text[from..to]`.
 * Returns `{ insert, anchor, head, skip }` or null when the default insertion
 * should run unchanged. `blocked` is set by the editor when the cursor sits in a
 * code span / fenced code block / HTML or comment node.
 */
export function markdownPairEdit({ text, from, to, token, blocked = false }) {
  if (blocked || typeof token !== 'string' || token.length !== 1 || !MARKDOWN_PAIR_TOKENS.includes(token)) return null;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > text.length || from > to) return null;
  const selected = text.slice(from, to);
  if (from !== to) {
    if (selected.includes('\n')) return null;
    // Wrapping `foo` with * produces *foo* and keeps the inner text selected.
    return { insert: token + selected + token, anchor: from + 1, head: to + 1, skip: false };
  }
  const prev = text[from - 1] || '';
  const next = text[from] || '';
  // Underscores inside words are left alone so snake_case stays untouched.
  if (token === '_' && isWordChar(prev)) return null;
  // Typing a dollar inside an open inline math span (odd count of unescaped
  // dollars earlier on the line) should not spawn a new empty pair.
  if (token === '$') {
    const lineStart = text.lastIndexOf('\n', from - 1) + 1;
    const before = [...text.slice(lineStart, from)].filter((char, index, line) => char === '$' && line[index - 1] !== '\\').length;
    if (before % 2 === 1) return null;
  }
  // Typing the closing token right before an identical one just moves past it.
  if (next === token) return { insert: '', anchor: from + 1, head: from + 1, skip: true };
  return { insert: token + token, anchor: from + 1, head: from + 1, skip: false };
}
