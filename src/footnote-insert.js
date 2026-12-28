// Insert a Markdown footnote reference at the caret and append its matching
// definition at the end of the document. Numbering scans every `[^n]` reference
// and `[^n]:` definition already in the source.

export function nextFootnoteNumber(text) {
  let max = 0;
  for (const match of String(text ?? '').matchAll(/\[\^(\d+)\]/g)) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max + 1;
}

export function insertFootnote(text, caret) {
  const source = String(text ?? '');
  const position = Math.max(0, Math.min(Number(caret) || 0, source.length));
  const number = nextFootnoteNumber(source);
  const reference = `[^${number}]`;
  const definition = `[^${number}]: `;
  const body = source.slice(0, position) + reference + source.slice(position);
  const separator = body.endsWith('\n\n') ? '' : body.endsWith('\n') ? '\n' : '\n\n';
  const next = body + separator + definition;
  return {
    text: next,
    caret: next.length,
    number,
    reference,
    definition
  };
}
