// Text encodings offered by File → Reopen with Encoding and the statistics
// shared with File → Get Info. TextDecoder labels follow WHATWG Encoding.
const ENCODINGS = Object.freeze({
  'UTF-8': 'utf-8',
  'UTF-16 LE': 'utf-16le',
  'UTF-16 BE': 'utf-16be',
  'GB18030': 'gb18030',
  'GBK': 'gbk',
  'Big5': 'big5',
  'Shift_JIS': 'shift_jis',
  'ISO-8859-1': 'iso-8859-1',
  'Windows-1252': 'windows-1252'
});

const ENCODING_LABELS = Object.freeze(Object.keys(ENCODINGS));

function canonicalEncoding(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const direct = ENCODING_LABELS.find(label => label.toLowerCase() === trimmed.toLowerCase());
  if (direct) return direct;
  const compact = trimmed.toLowerCase().replace(/[\s_-]/g, '');
  return ENCODING_LABELS.find(label => label.toLowerCase().replace(/[\s_-]/g, '') === compact) || null;
}

function decodeWithEncoding(bytes, label) {
  const canonical = canonicalEncoding(label);
  if (!canonical) throw new Error('不支持的文本编码。');
  const decoder = new TextDecoder(ENCODINGS[canonical], { fatal: false });
  return { text: decoder.decode(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)), encoding: canonical };
}

const wordSegments = new Intl.Segmenter('zh-CN', { granularity: 'word' });

function contentStatistics(source) {
  const text = String(source ?? '').replace(/^\uFEFF/, '');
  let characters = 0;
  let nonWhitespace = 0;
  for (const character of text) {
    characters++;
    if (!/\s/u.test(character)) nonWhitespace++;
  }
  let words = 0;
  for (const part of wordSegments.segment(text)) {
    if (!part.isWordLike) continue;
    const han = (part.segment.match(/[\p{Script=Han}]/gu) || []).length;
    words += han || 1;
  }
  const paragraphs = text.split(/\r?\n[ \t]*\r?\n/).filter(block => block.trim()).length;
  const lines = 1 + (text.match(/\r\n?|\n/g)?.length || 0);
  return {
    words,
    characters,
    nonWhitespace,
    lines,
    paragraphs,
    minutes: Math.max(1, Math.ceil(words / 250))
  };
}

module.exports = {
  ENCODINGS,
  ENCODING_LABELS,
  canonicalEncoding,
  decodeWithEncoding,
  contentStatistics
};