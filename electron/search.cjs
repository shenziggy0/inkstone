// Folder-wide text search, executed in the main process so a folder's content
// never has to travel through IPC. The renderer only receives the matches and
// the short context around them.
const fs = require('node:fs/promises');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { MAX_RESULTS_PER_FILE, escapeRegExp, buildMatcher, lineMatches } = require('./search-worker.cjs');
const { SUPPORTED_EXTENSIONS, isSupportedDocument } = require('./file-types.cjs');

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_RESULTS = 500;
const MAX_LINE_LENGTH = 240;
// Directories that never carry the document a user is looking for, and whose
// traversal would dominate the cost of one query.
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'target', 'build', 'out', '.next', '.cache']);
const MARKDOWN_FILE = new RegExp(`\\.(${SUPPORTED_EXTENSIONS.join('|')})$`, 'i');
const UTF8 = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true });

// The same extensions the workspace tree lists (all 13 Markdown extensions plus
// the two plain-text extensions). Exported so the file-tree operations and the
// search cannot drift apart.
const isMarkdownFile = name => isSupportedDocument(name);

/** Trim one line to a readable window around its first match. */
function snippetOf(line, ranges) {
  const indent = Math.min(line.match(/^[ \t]*/)[0].length, ranges[0][0]);
  let text = line.slice(indent);
  let shifted = ranges.map(([from, to]) => [from - indent, to - indent]);
  if (text.length <= MAX_LINE_LENGTH) return { text, ranges: shifted };
  const first = Math.max(0, shifted[0][0]);
  const start = Math.max(0, Math.min(first - 60, text.length - MAX_LINE_LENGTH));
  const head = start > 0 ? '…' : '';
  const tail = start + MAX_LINE_LENGTH < text.length ? '…' : '';
  const window = text.slice(start, start + MAX_LINE_LENGTH);
  const shift = head.length - start;
  text = head + window + tail;
  shifted = shifted.map(([from, to]) => [from + shift, to + shift]).filter(([from]) => from >= 0 && from <= text.length);
  return { text, ranges: shifted };
}

// The store and CodeMirror retain the BOM. Omit it from matching (including
// ^ anchors) and snippets, but count it in the first line's editor column.
function searchableLines(source) {
  const text = String(source);
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  return { lines: text.slice(bom).split(/\r\n?|\n/), bom };
}

/**
 * Matches of one file's text. `overrides` wins over the bytes on disk, so an
 * open document with unsaved edits is searched as the user sees it.
 */
function searchText(source, matcher, { maxPerFile = MAX_RESULTS_PER_FILE } = {}) {
  const { lines, bom } = searchableLines(source);
  const matches = [];
  for (let index = 0; index < lines.length && matches.length < maxPerFile; index++) {
    const ranges = lineMatches(matcher.expression, lines[index]);
    if (!ranges.length) continue;
    matches.push(searchHit(lines[index], index, ranges, bom));
  }
  return matches;
}

function searchHit(line, index, ranges, bom) {
  return { line: index + 1, column: ranges[0][0] + 1 + (index === 0 ? bom : 0), ...snippetOf(line, ranges) };
}

/** The worker enforces its matching budget locally, independent of message latency. */
function matchRegexLine(query, line, caseSensitive, token) {
  return new Promise(resolve => {
    let worker;
    try {
      worker = new Worker(path.join(__dirname, 'search-worker.cjs'), {
        workerData: { query, line, caseSensitive, regex: true }
      });
    } catch {
      resolve(null);
      return;
    }
    const fail = () => {
      resolve(null);
      worker.terminate().catch(() => {});
    };
    // A cancelled search may have been waiting for this worker to start.
    worker.once('message', message => {
      if (message !== 'ready' || token.cancelled) return fail();
      worker.once('message', resolve);
      worker.postMessage('match');
    });
    worker.once('error', fail);
    worker.once('exit', () => resolve(null));
  });
}

/** Every Markdown file below `root`, skipping build output and dot folders. */
async function listSearchFiles(root, { depth = 0, budget = { count: 0 } } = {}) {
  if (depth > 12 || budget.count >= 5000) return [];
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name) || entry.isSymbolicLink()) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listSearchFiles(full, { depth: depth + 1, budget }));
      continue;
    }
    if (!entry.isFile() || !isMarkdownFile(entry.name)) continue;
    files.push(full);
    if (++budget.count >= 5000) break;
  }
  return files;
}

/**
 * Search every Markdown file of `root` for `query`.
 *
 * `token` is a mutable `{ cancelled }` record: a new query (or the user pressing
 * Escape) flips it, and the walk stops before doing more work. `overrides` maps
 * absolute paths to the live editor content of documents with unsaved changes.
 */
async function searchFolder(root, query, options = {}) {
  const {
    caseSensitive = false, regex = false, overrides = new Map(), token = { cancelled: false },
    maxPerFile = MAX_RESULTS_PER_FILE, maxResults = MAX_RESULTS, maxFileBytes = MAX_FILE_BYTES, drafts = []
  } = options;
  const text = String(query ?? '');
  const result = { query: text, files: [], total: 0, truncated: false, cancelled: false, skippedLarge: 0, skippedSlow: 0 };
  if (!text) return result;
  // Validate once before walking the folder; only workers execute regex matches.
  const matcher = buildMatcher(text, { caseSensitive, regex });
  const addMatches = async (entry, source) => {
    const limit = Math.min(maxPerFile, maxResults - result.total);
    const matches = regex ? [] : searchText(source, matcher, { maxPerFile: limit });
    if (regex) {
      const { lines, bom } = searchableLines(source);
      for (let index = 0; index < lines.length && matches.length < limit && !token.cancelled; index++) {
        const ranges = await matchRegexLine(text, lines[index], caseSensitive, token);
        if (token.cancelled) break;
        if (ranges === null) result.skippedSlow++;
        else if (ranges.length) matches.push(searchHit(lines[index], index, ranges, bom));
      }
    }
    if (!matches.length) return;
    result.files.push({ ...entry, matches });
    result.total += matches.length;
    result.truncated = result.total >= maxResults;
  };
  for (const { documentId, name, content } of drafts) {
    if (token.cancelled || result.truncated) break;
    await addMatches({ documentId, name, relative: '草稿' }, content);
  }
  for (const file of root && !result.truncated && !token.cancelled ? await listSearchFiles(root) : []) {
    if (token.cancelled) break;
    let source = overrides instanceof Map ? overrides.get(file) : null;
    if (typeof source !== 'string') {
      const stat = await fs.stat(file).catch(() => null);
      if (!stat || !stat.isFile()) continue;
      if (stat.size > maxFileBytes) { result.skippedLarge++; continue; }
      source = UTF8.decode(await fs.readFile(file).catch(() => Buffer.alloc(0)));
    }
    if (token.cancelled) break;
    await addMatches({
      path: file,
      name: path.basename(file),
      relative: path.relative(root, file).split(path.sep).join('/')
    }, source);
    if (result.truncated) break;
  }
  result.cancelled = !!token.cancelled;
  return result;
}

// ── File-tree name validation ───────────────────────────────────────────────

// Windows reserves these device names in every directory, with or without an
// extension. Accepting them would create a file that can never be opened again.
const RESERVED_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const ILLEGAL_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/;

/**
 * Validate one file or folder name typed by the user.
 * Returns `{ ok: true, name }` or `{ ok: false, error }` with a Chinese reason.
 */
function validateEntryName(name) {
  const value = String(name ?? '').trim();
  if (!value) return { ok: false, error: '名称不能为空。' };
  if (value === '.' || value === '..') return { ok: false, error: '名称不能是 “.” 或 “..”。' };
  if (value.length > 120) return { ok: false, error: '名称不能超过 120 个字符。' };
  if (ILLEGAL_CHARACTERS.test(value)) return { ok: false, error: '名称不能包含以下字符之一：< > : " / \\ | ? *' };
  if (/[. ]$/.test(value)) return { ok: false, error: '名称不能以空格或句点结尾。' };
  if (value.startsWith('.')) return { ok: false, error: '名称不能以句点开头。' };
  if (RESERVED_NAMES.test(value)) return { ok: false, error: `“${value}” 是 Windows 保留名称，请换一个。` };
  return { ok: true, name: value };
}

module.exports = {
  MAX_FILE_BYTES, MAX_RESULTS, MAX_RESULTS_PER_FILE, SKIPPED_DIRECTORIES, MARKDOWN_FILE,
  isMarkdownFile, escapeRegExp, buildMatcher, searchText, listSearchFiles, searchFolder,
  validateEntryName, snippetOf
};
