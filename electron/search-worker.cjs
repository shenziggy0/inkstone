const { parentPort, workerData } = require('node:worker_threads');

const MAX_RESULTS_PER_FILE = 20;

/** Escape a literal query so it can be used inside a regular expression. */
const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Build the matcher for one query. `regex` lets a user write a real expression;
 * a malformed one falls back to a literal so the search never just fails.
 */
function buildMatcher(query, { caseSensitive = false, regex = false } = {}) {
  const text = String(query ?? '');
  if (!text) return null;
  const flags = caseSensitive ? 'g' : 'gi';
  let expression;
  if (regex) {
    try { expression = new RegExp(text, flags); }
    catch { expression = new RegExp(escapeRegExp(text), flags); }
  } else expression = new RegExp(escapeRegExp(text), flags);
  return { expression, test: line => { expression.lastIndex = 0; return expression.exec(line); } };
}

/** Match ranges of one line, capped at the per-file result limit. */
function lineMatches(expression, line) {
  const ranges = [];
  expression.lastIndex = 0;
  let match;
  while (ranges.length < MAX_RESULTS_PER_FILE && (match = expression.exec(line))) {
    // A zero-width match (`^`, `\b`) still marks one character so the snippet
    // has something to highlight; the loop then advances by hand.
    const length = Math.max(1, match[0].length);
    ranges.push([match.index, match.index + length]);
    expression.lastIndex = match.index + length;
    if (expression.lastIndex >= line.length) break;
  }
  return ranges;
}

if (parentPort) {
  const { query, line, caseSensitive, regex } = workerData;
  const { expression } = buildMatcher(query, { caseSensitive, regex });
  parentPort.postMessage(lineMatches(expression, line));
}

module.exports = { MAX_RESULTS_PER_FILE, escapeRegExp, buildMatcher, lineMatches };
