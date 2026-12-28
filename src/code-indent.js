// Re-indentation used by Markdown → "Use Shift+Tab to auto indent selected code".
// The whole code block is scanned so a selection in the middle still knows its
// nesting depth; only the selected lines are rewritten by the editor.

const closingLead = /^[ \t]*([}\])]+)/;
const isBlank = line => !line.trim();

function scanBracketDelta(line, state) {
  // Ignores bracket characters inside strings and line/block comments.
  let delta = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const next = line[index + 1];
    if (state.block) {
      if (char === '*' && next === '/') { state.block = false; index++; }
      continue;
    }
    if (state.quote) {
      if (char === '\\') { index++; continue; }
      if (char === state.quote) state.quote = '';
      continue;
    }
    if (char === '/' && next === '/') break;
    if (char === '/' && next === '*') { state.block = true; index++; continue; }
    if (char === '"' || char === "'" || char === '`') { state.quote = char; continue; }
    if (char === '{' || char === '[' || char === '(') delta++;
    else if (char === '}' || char === ']' || char === ')') delta--;
  }
  state.quote = ''; // do not carry an unterminated single-line quote across lines
  return delta;
}

function bracketIndents(lines, indentSize) {
  const unit = ' '.repeat(indentSize);
  const state = { quote: '', block: false };
  let depth = 0;
  return lines.map(line => {
    if (isBlank(line)) return '';
    const stripped = line.trim();
    const closers = (closingLead.exec(stripped)?.[1] || '').length;
    const level = Math.max(0, depth - closers);
    const delta = scanBracketDelta(stripped, state);
    depth = Math.max(0, depth + delta);
    return unit.repeat(level) + stripped;
  });
}

const PY_DEDENT = /^(?:elif\b|else\s*:|except\b|finally\s*:)/;
const PY_HEADER = /^(?:async\s+def|def|class|for|while|if|elif|with|try|except|finally|else|match|case)\b/;

function pythonIndents(lines, indentSize) {
  const unit = ' '.repeat(indentSize);
  // Each frame records the body indent level its header opened and its kind,
  // so `return` can unwind to the nearest def and `break` to the nearest loop.
  const stack = [];
  const bodyLevel = () => (stack.length ? stack[stack.length - 1].body : 0);
  return lines.map(line => {
    if (isBlank(line)) return '';
    const stripped = line.trim();
    const word = /^(?:async\s+)?([A-Za-z_]+)/.exec(stripped)?.[1] || '';
    let level;
    let header = PY_HEADER.test(stripped);
    if (PY_DEDENT.test(stripped)) {
      // The previous clause body ended: reuse its header level and reopen.
      const previous = stack.pop();
      level = previous ? Math.max(0, previous.body - 1) : bodyLevel();
      if (word === 'else' && stack.length && ['for', 'while'].includes(stack[stack.length - 1].kind)) {
        // for/while ... else keeps the loop's header level.
        level = Math.max(0, stack.pop().body - 1);
      }
      header = stripped.endsWith(':');
    } else if (word === 'return' || word === 'yield') {
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.kind === 'def') { level = top.body; break; }
        stack.pop();
      }
      level ??= bodyLevel();
    } else if (word === 'break' || word === 'continue') {
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.kind === 'loop') { level = top.body; break; }
        stack.pop();
      }
      level ??= bodyLevel();
    } else {
      level = bodyLevel();
    }
    if (header && stripped.endsWith(':')) {
      const kind = word === 'def' || word === 'class' ? 'def' : (word === 'for' || word === 'while' ? 'loop' : 'block');
      stack.push({ kind, body: level + 1 });
    }
    return unit.repeat(level) + stripped;
  });
}

/**
 * Re-indent lines `[startIndex, endIndex)` of a code block. Indentation outside
 * the range is left untouched, and the base indent comes from the block's first
 * non-blank line so code inside a list or blockquote keeps its container offset.
 */
export function reindentCodeLines(source, startIndex, endIndex, { language = '', indentSize = 2 } = {}) {
  const lines = String(source).split('\n');
  const firstNonBlank = lines.findIndex(line => !isBlank(line));
  if (firstNonBlank < 0) return lines;
  const baseMatch = /^[ \t]*/.exec(lines[firstNonBlank])[0];
  const lang = String(language || '').trim().toLowerCase();
  const python = /^py(thon)?3?$/.test(lang) || lang === 'py';
  const relative = (python ? pythonIndents : bracketIndents)(lines.map(line => line.trimStart()), indentSize);
  const from = Math.max(0, Math.min(startIndex, lines.length));
  const to = Math.max(from, Math.min(endIndex, lines.length));
  for (let index = from; index < to; index++) {
    lines[index] = isBlank(lines[index]) ? '' : baseMatch + relative[index];
  }
  return lines;
}

/**
 * Re-indent a Markdown code fence body. The caller passes the text between the
 * opening and closing fences; a preserved trailing newline is restored so the
 * replacement has the same shape as the block it came from.
 */
export function reindentFenceBody(body, startIndex, endIndex, options = {}) {
  const source = String(body ?? '');
  const trailing = /\n$/.test(source);
  const lines = reindentCodeLines(trailing ? source.slice(0, -1) : source, startIndex, endIndex, options);
  return lines.join('\n') + (trailing ? '\n' : '');
}
