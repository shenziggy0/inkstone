// Format → 图像 → 缩放图片: rewrite a Markdown image or <img> tag so the zoom
// value is carried in a real HTML style attribute that also renders in live
// preview and exports.

export function normalizeZoomPercent(percent) {
  const value = Math.round(Number(percent));
  if (!Number.isFinite(value)) return 100;
  return Math.max(1, Math.min(1000, value));
}

const escapeAttr = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Update (or add) `zoom` inside an existing <img ...> tag. */
export function updateHtmlImageZoom(tag, percent) {
  const zoom = normalizeZoomPercent(percent);
  const source = String(tag ?? '');
  const styleMatch = /\bstyle\s*=\s*"([^"]*)"/i.exec(source) || /\bstyle\s*=\s*'([^']*)'/i.exec(source);
  const declarations = (styleMatch?.[1] || '')
    .split(';')
    .map(part => part.trim())
    .filter(part => part && !/^zoom\s*:/i.test(part));
  declarations.push(`zoom:${zoom}%;`);
  const style = `style="${declarations.join(';')}"`;
  if (styleMatch) return source.slice(0, styleMatch.index) + style + source.slice(styleMatch.index + styleMatch[0].length);
  if (/\/>\s*$/.test(source)) return source.replace(/\s*\/>\s*$/, ` ${style} />`);
  if (/>\s*$/.test(source)) return source.replace(/\s*>\s*$/, ` ${style}>`);
  return `${source} ${style}`;
}

/** Convert a Markdown image to an HTML <img> with the requested zoom. */
export function markdownImageWithZoom({ src, alt = '' }, percent) {
  return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" style="zoom:${normalizeZoomPercent(percent)}%;" />`;
}

/**
 * Rewrite `match` ({kind:'markdown'|'html', src, alt, markup?}) into a zoomed
 * image tag.
 */
export function zoomImageMarkup(match, percent) {
  if (!match) return null;
  if (match.kind === 'html' && match.markup) return updateHtmlImageZoom(match.markup, percent);
  return markdownImageWithZoom(match, percent);
}

/**
 * Replace the image described by `target` inside `text`. Finds the match by
 * offsets when available, otherwise by src + alt.
 */
export function zoomImageInText(text, target, percent) {
  const source = String(text ?? '');
  if (!target) return null;
  const markdownPattern = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  const htmlPattern = /<img\b[^>]*>/gi;
  const matches = [];
  for (const match of source.matchAll(markdownPattern)) {
    matches.push({ kind: 'markdown', start: match.index, end: match.index + match[0].length, src: match[2], alt: match[1], markup: match[0] });
  }
  for (const match of source.matchAll(htmlPattern)) {
    const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[0])?.slice(1).find(Boolean) || '';
    if (!src) continue;
    const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[0])?.slice(1).find(Boolean) || '';
    matches.push({ kind: 'html', start: match.index, end: match.index + match[0].length, src, alt, markup: match[0] });
  }
  let found = null;
  if (Number.isFinite(target.start) && Number.isFinite(target.end)) {
    found = matches.find(match => match.start === target.start && match.end === target.end);
  }
  if (!found) found = matches.find(match => match.src === target.src && match.alt === (target.alt || ''));
  if (!found) found = matches.find(match => match.src === target.src);
  if (!found) return null;
  const replacement = zoomImageMarkup(found, percent);
  return { text: source.slice(0, found.start) + replacement + source.slice(found.end), from: found.start, to: found.end, insert: replacement };
}
