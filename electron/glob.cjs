// Minimal glob matching for Files → "File Tree / Library → Custom Patterns".
// Rules follow Typora's wording: Markdown/text files are included by default,
// positive patterns add more files, and patterns prefixed with "!" exclude.
//   *.csv            matches csv files at any depth
//   !**/draft-*.md   excludes draft-*.md anywhere in the tree
const { isSupportedDocument } = require('./file-types.cjs');

function globSource(pattern) {
  let source = '';
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        if (pattern[index + 2] === '/') { source += '(?:.*/)?'; index += 2; }
        else { source += '.*'; index += 1; }
      } else source += '[^/]*';
    } else if (char === '?') source += '[^/]';
    else if (char === '{') {
      const end = pattern.indexOf('}', index);
      if (end > index) {
        const choices = pattern.slice(index + 1, end).split(',').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        source += `(?:${choices.join('|')})`;
        index = end;
      } else source += '\\{';
    } else source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return source;
}

function globToRegExp(pattern) {
  let raw = String(pattern || '').trim();
  let source = globSource(raw);
  if (!raw.includes('/')) source = `(?:.*/)?${source}`;
  return new RegExp(`^${source}$`);
}

function validatePattern(pattern) {
  const text = String(pattern || '').trim();
  if (!text || text.length > 200 || text.includes('\0')) return { ok: false, message: '规则为空或过长。' };
  if (/^!+\s*$/.test(text)) return { ok: false, message: '排除规则缺少模式。' };
  const open = (text.match(/\[/g) || []).length;
  const close = (text.match(/\]/g) || []).length;
  if (open !== close) return { ok: false, message: '字符组括号不匹配。' };
  return { ok: true };
}

function compileFileFilter(patterns = []) {
  const include = [];
  const exclude = [];
  for (const entry of Array.isArray(patterns) ? patterns : []) {
    const text = String(entry || '').trim();
    if (!text || !validatePattern(text).ok) continue;
    if (text.startsWith('!')) exclude.push(globToRegExp(text.slice(1).trim()));
    else include.push(globToRegExp(text));
  }
  const baseFile = name => isSupportedDocument(name);
  return relativePath => {
    const relative = String(relativePath || '').split('\\').join('/');
    const name = relative.slice(relative.lastIndexOf('/') + 1);
    const included = baseFile(name) || include.some(regex => regex.test(relative));
    if (!included) return false;
    return !exclude.some(regex => regex.test(relative));
  };
}

module.exports = { globToRegExp, validatePattern, compileFileFilter };
