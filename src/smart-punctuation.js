/**
 * Typing-time smart punctuation (Typora: Markdown → Smart Punctuation →
 * Convert on Input). Pure helper shared by the editor transaction filter and
 * its unit tests.
 *
 * Return value: `{ remove, insert }` — replace `remove` characters directly
 * before the typed character plus the typed character itself with `insert`.
 * `null` leaves the typed input untouched.
 */
const CLOSING_BEFORE = /[\p{L}\p{N}\)\]\}.!,;:?\u2019\u201d\u201c»›」』》〉]/u;

export const SMART_QUOTES_STYLES = Object.freeze({
  curly: Object.freeze({ double: ['“', '”'], single: ['‘', '’'] }),
  guillemet: Object.freeze({ double: ['«', '»'], single: ['‹', '›'] }),
  german: Object.freeze({ double: ['„', '“'], single: ['‚', '‘'] }),
  cjk: Object.freeze({ double: ['「', '」'], single: ['『', '』'] }),
  angle: Object.freeze({ double: ['《', '》'], single: ['〈', '〉'] })
});

export function normalizeSmartQuotesStyle(style) {
  return Object.prototype.hasOwnProperty.call(SMART_QUOTES_STYLES, style) ? style : 'curly';
}

function quoteStyle(style) {
  return SMART_QUOTES_STYLES[normalizeSmartQuotesStyle(style)];
}

export function smartPunctuationEdit(before, typed, { quotes = false, dashes = false, quotesStyle = 'curly' } = {}) {
  if (typeof typed !== 'string' || !typed) return null;
  if (quotes && (typed === '"' || typed === "'")) {
    const prev = before.slice(-1);
    const closing = !!prev && CLOSING_BEFORE.test(prev);
    const style = quoteStyle(quotesStyle);
    if (typed === '"') return { remove: 0, insert: closing ? style.double[1] : style.double[0] };
    return { remove: 0, insert: closing ? style.single[1] : style.single[0] };
  }
  if (dashes && typed !== '-') {
    if (before.endsWith('---')) return { remove: 3, insert: `—${typed}` };
    if (before.endsWith('--')) return { remove: 2, insert: `–${typed}` };
  }
  return null;
}

export const SMART_PUNCTUATION_DEFAULTS = Object.freeze({ mode: 'off', quotes: false, dashes: false });


/**
 * Batch conversion for IME composition commits and pasted text. Quotes are
 * chosen from the running previous character (seeded by `before`), and dash
 * runs are replaced without needing a following character.
 */
export function smartPunctuationTransform(text, { quotes = false, dashes = false, quotesStyle = 'curly' } = {}, before = '') {
  const source = String(text ?? '');
  if (!source) return source;
  const style = quoteStyle(quotesStyle);
  let out = '';
  let prev = String(before || '').slice(-1);
  for (const char of source) {
    if (quotes && (char === '"' || char === "'")) {
      const closing = !!prev && CLOSING_BEFORE.test(prev);
      out += char === '"'
        ? (closing ? style.double[1] : style.double[0])
        : (closing ? style.single[1] : style.single[0]);
    } else {
      out += char;
    }
    prev = out.slice(-1);
  }
  if (dashes) out = out.replace(/---/g, '—').replace(/--/g, '–');
  return out;
}
