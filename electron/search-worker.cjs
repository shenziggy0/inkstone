const { parentPort, workerData } = require('node:worker_threads');

const MAX_RESULTS_PER_FILE = 20;

/** Escape a literal query so it can be used inside a regular expression. */
const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Only literal mode escapes the query; invalid regexes must reach the caller. */
function buildMatcher(query, { caseSensitive = false, regex = false } = {}) {
  const text = String(query ?? '');
  if (!text) return null;
  const flags = caseSensitive ? 'g' : 'gi';
  // Prefer whole code points for regexes such as ".". Retain support for
  // legacy escapes accepted only by non-Unicode JavaScript expressions.
  let expression;
  if (regex) {
    try { expression = new RegExp(text, flags + 'u'); }
    catch { expression = new RegExp(text, flags); }
  } else expression = new RegExp(escapeRegExp(text), flags);
  return { expression, test: line => { expression.lastIndex = 0; return expression.exec(line); } };
}

/** Match ranges of one line, capped at the per-file result limit. */
function lineMatches(expression, line) {
  const ranges = [];
  expression.lastIndex = 0;
  let match;
  while (ranges.length < MAX_RESULTS_PER_FILE && (match = expression.exec(line))) {
    const end = match.index + match[0].length;
    ranges.push([match.index, end]);
    // A zero-width result is an insertion point. Advance only the scanner,
    // never the selection, and never resume inside a surrogate pair.
    if (!match[0].length) {
      if (end === line.length) break;
      expression.lastIndex = end + (line.codePointAt(end) > 0xffff ? 2 : 1);
    }
  }
  return ranges;
}

if (parentPort) {
  const { Script, createContext } = require('node:vm');
  const { query, line, caseSensitive, regex } = workerData;
  const { expression } = buildMatcher(query, { caseSensitive, regex });
  // Only the trusted matching call is timed. Both the pattern and the line stay data.
  const matchLine = new Script('lineMatches(expression, line)');
  const context = createContext({ lineMatches, expression, line });
  parentPort.once('message', () => {
    let ranges;
    try { ranges = matchLine.runInContext(context, { timeout: 200 }); }
    catch (error) {
      if (error.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw error;
      ranges = null;
    }
    parentPort.postMessage(ranges);
  });
  parentPort.postMessage('ready');
}

module.exports = { MAX_RESULTS_PER_FILE, escapeRegExp, buildMatcher, lineMatches };
