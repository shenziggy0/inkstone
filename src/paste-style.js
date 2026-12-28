// Edit → Paste and Match Style. Rich clipboard HTML is reduced to plain text
// and normalised for the Markdown source; inside a code fence the clipboard
// text is inserted verbatim (line endings normalised only).

const NAMED_ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'"
};

function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    const key = entity.toLowerCase();
    if (key in NAMED_ENTITIES) return NAMED_ENTITIES[key];
    const code = key.startsWith('#x') ? parseInt(key.slice(2), 16) : key.startsWith('#') ? parseInt(key.slice(1), 10) : NaN;
    if (!Number.isFinite(code)) return match;
    try { return String.fromCodePoint(code); } catch { return match; }
  });
}

export function htmlToPlainText(html) {
  const source = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|section|article|header|footer|li|ul|ol|tr|table|blockquote|pre|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(source);
}

function normalizeText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .split('\n')
    .map(line => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

export function cleanMatchedPaste({ text = '', html = '', inCode = false } = {}) {
  if (inCode) return String(text ?? '').replace(/\r\n?/g, '\n');
  let plain = '';
  if (html) {
    plain = htmlToPlainText(html);
    // An HTML clipboard entry that only wraps whitespace still lets the plain
    // text variant win.
    if (!plain.trim() && text) plain = String(text);
  } else {
    plain = String(text ?? '');
  }
  const cleaned = normalizeText(plain);
  // Keep the insertion tidy without eating intentional leading indentation.
  return cleaned.replace(/^\n+/, '').replace(/\n+$/, '');
}
