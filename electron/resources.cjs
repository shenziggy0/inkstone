const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { randomUUID } = require('node:crypto');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { inside, frontMatterImageRoot } = require('./store.cjs');
const { IMAGE_MIME, isNetworkPath, isNetworkFileURL, resolveDocumentLink, decodeReference } = require('./assets.cjs');
// search.cjs installs its own search worker on import off the main thread.
const { MARKDOWN_FILE, SKIPPED_DIRECTORIES, MAX_FILE_BYTES } = isMainThread ? require('./search.cjs') : workerData;
const isMarkdownFile = file => MARKDOWN_FILE.test(file);
const { splitLinkTarget, safeDecode } = require('../src/links.js');
const { yamlScalar, frontMatterBounds } = require('./front-matter.mjs');

const TRASH = process.platform === 'darwin' ? '废纸篓' : '回收站';
const LIMIT = 500;
const HEADING_LIMIT = 2000;
const folded = value => value.normalize('NFC').toLowerCase();
const displayPath = value => value.split(path.sep).join('/');

// Keep the flat assets/ layout required by first-save migration and Save As.
// A Unicode filename may consume up to four filesystem bytes per character.
function resourceFilename(name, extension, documentPath) {
  if (!/^(png|jpg|jpeg|gif|webp)$/i.test(extension)) throw new Error('不支持的图片格式。');
  const stem = text => [...text.normalize('NFC').replace(/[^\p{L}\p{N}_-]/gu, '-')].slice(0, 26).join('') || 'image';
  const prefix = documentPath ? stem(path.parse(documentPath).name) + '-' : '';
  return prefix + stem(name) + '-' + randomUUID().slice(0, 8) + '.' + extension.toLowerCase();
}

function frontMatterTags(content, add) {
  let list = false;
  for (const line of content.split('\n')) {
    const key = /^tags?\s*:\s*(.*)$/i.exec(line);
    const item = list && /^\s*-\s+(.+)$/.exec(line);
    if (!key && !item) { if (line.trim()) list = false; continue; }
    list = !!item || !key[1];
    const raw = (item || key)[1].replace(/^\[(.*)\]$/, '$1');
    for (const part of raw.split(',')) {
      const title = yamlScalar(part)?.replace(/^#/, '');
      if (title) add(title);
    }
  }
}

// Ask the same Markdown grammar as the editor. Literal code, comments and
// link destinations must not become tags or phantom images.
let parser;
function references(content) {
  parser ??= require('./markdown-parser.mjs').createMarkdownParser();
  const { parseFragment } = require('parse5');
  const tags = new Set(), images = [], links = [], headings = [];
  const add = tag => { if (tag.length <= 80) tags.add(tag); };
  function html(source, line) {
    if (!/<(?:img|a)\b/i.test(source)) return;
    const nodes = [parseFragment(source, { sourceCodeLocationInfo: true })];
    while (nodes.length) {
      const node = nodes.pop();
      if (node.childNodes) for (let i = node.childNodes.length - 1; i >= 0; i--) nodes.push(node.childNodes[i]);
      if (node.tagName !== 'img' && node.tagName !== 'a') continue;
      const image = node.tagName === 'img';
      const src = node.attrs.find(attr => attr.name === (image ? 'src' : 'href'))?.value;
      if (src) (image ? images : links).push({ src, line: line + (node.sourceCodeLocation?.startLine ?? 1) - 1 });
    }
  }
  let line = 1;
  const tokens = parser.parse(content.replace(/^\uFEFF/, ''), {});
  for (const [index, token] of tokens.entries()) {
    if (token.map) line = token.map[0] + 1;
    if (token.type === 'heading_open' && token.map) {
      const title = tokens[index + 1]?.content || '';
      if (title) headings.push({ title, line });
    }
    if (token.type === 'front_matter') frontMatterTags(token.content, add);
    if (token.type === 'html_block') html(token.content, line);
    if (token.type !== 'inline') continue;
    for (const child of token.children || []) {
      if (child.type === 'image') images.push({ src: child.attrGet('src') || '', line });
      if (child.type === 'link_open') links.push({ src: child.attrGet('href') || '', line });
      if (child.type === 'html_inline') html(child.content, line);
      if (child.type === 'softbreak' || child.type === 'hardbreak') line++;
      if (child.type === 'text') {
        for (const match of child.content.matchAll(/(?:^|[\s，。；、（(])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu)) add(match[1]);
      }
    }
  }
  return { images, links, headings, tags: [...tags] };
}

function isRemote(src) {
  return /^[a-z][\w+.-]*:/i.test(src) && !/^(?:file:|[a-z]:[\\/])/i.test(src);
}

// Passive hover and backlink scans only need a lexical target. Never probe
// arbitrary paths supplied by another document, including network URLs.
function markdownTarget(src, file) {
  const link = splitLinkTarget(src);
  if (link.kind !== 'local' || !file || isNetworkPath(file)) return null;
  let raw = decodeReference(link.path);
  if (!raw || raw.length > 4096 || raw.includes('\0') || isNetworkPath(raw)) return null;
  if (/^file:/i.test(raw)) {
    try {
      const url = new URL(raw);
      if (isNetworkFileURL(url)) return null;
      raw = fileURLToPath(url);
    } catch { return null; }
  }
  if (!isMarkdownFile(raw) || isNetworkPath(raw) || isRemote(raw)) return null;
  return path.resolve(path.dirname(file), raw);
}

async function previewLink(store, root, id, href) {
  if (typeof href !== 'string' || href.length > 4096) return null;
  const doc = store.get(id);
  const file = markdownTarget(href, doc.path);
  if (!file) return null;
  const scope = root && !isNetworkPath(root) && inside(root, doc.path) ? root : path.dirname(doc.path);
  if (scope === path.parse(scope).root || !inside(scope, file)) return null;
  // Reject symlinked intermediate folders before opening anything under them.
  let parent = scope;
  for (const part of path.relative(scope, file).split(path.sep).slice(0, -1)) {
    if (part.startsWith('.') || SKIPPED_DIRECTORIES.has(part)) return null;
    parent = path.join(parent, part);
    if (!(await fs.lstat(parent)).isDirectory()) return null;
  }
  if (path.basename(file).startsWith('.') || !await localFile(file, scope)) return null;
  const open = [...store.documents.values()].find(item => item.path === file);
  let source = open?.content;
  if (source === undefined) {
    const handle = await fs.open(file, 'r');
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(65536), 0, 65536, 0);
      source = new TextDecoder('utf8', { fatal: true }).decode(buffer.subarray(0, bytesRead), { stream: bytesRead === buffer.length });
    } finally { await handle.close(); }
  }
  if (source.includes('\0')) return null;
  const excerpt = source.slice(0, 65536).replace(/\r\n?/g, '\n');
  const bounds = frontMatterBounds(excerpt);
  const close = bounds && excerpt.indexOf('\n', bounds.closeStart);
  return { name: path.basename(file), excerpt: !bounds ? excerpt : close < 0 ? '' : excerpt.slice(close + 1) };
}

async function scanDocument(doc, { resolveAsset, resourcePath, getImageRoot }) {
  const { images, links, tags } = await scanWorker({ mode: 'parse', content: doc.content });
  const result = { images: [], broken: [], tags, remote: 0, truncated: false,
    imageRoot: frontMatterImageRoot(doc.content) || getImageRoot?.() || null };
  const seen = new Set();
  for (const { src, line } of images) {
    if (isRemote(src)) { result.remote++; continue; }
    if (seen.has(src)) continue;
    if (seen.size >= LIMIT) { result.truncated = true; break; }
    seen.add(src);
    try {
      const stat = await fs.stat(await resolveAsset(doc, src, result.imageRoot ?? ''));
      if (!stat.isFile() || !stat.size) throw new Error();
      result.images.push({ src, line, bytes: stat.size });
    } catch {
      result.broken.push({ src: decodeReference(src).slice(0, 4096), line, kind: '图片缺失或路径受限' });
    }
  }
  seen.clear();
  for (const { src, line } of links) {
    const target = splitLinkTarget(src);
    if (target.kind !== 'local' || !isMarkdownFile(target.path) || seen.has(target.path)) continue;
    if (seen.size >= LIMIT) { result.truncated = true; break; }
    seen.add(target.path);
    try {
      const file = await resolveDocumentLink(target.path, { documentPath: resourcePath(doc) });
      if (!isMarkdownFile(file) || !(await fs.stat(file)).isFile()) throw new Error();
    } catch {
      result.broken.push({ src: target.path.slice(0, 4096), line, kind: '文档不存在或路径受限' });
    }
  }
  return result;
}

function fingerprint(stat) {
  return [stat.dev, stat.ino, stat.size, stat.ctimeMs, stat.mtimeMs].join('/');
}

async function localFile(file, root) {
  if (isNetworkPath(file) || !inside(root, file)) return null;
  const stat = await fs.lstat(file);
  if (!stat.isFile() || await fs.realpath(file) !== file) return null;
  return stat;
}

// No destructive operation takes a renderer path. Only the current document's
// own adjacent assets/ directory can produce handles, never a configured root.
async function scanWorkspace({ root, file, open = [], multipleWindows, imageRoot }) {
  const result = { backlinks: [], tagged: [], headings: [], unused: [], scanned: 0, skipped: 0, truncated: false, reason: '', trashName: TRASH };
  if (!root || !path.isAbsolute(root) || isNetworkPath(root) || path.parse(root).root === root || await fs.realpath(root) !== root) {
    throw new Error('请打开本地文稿文件夹。');
  }
  const protect = reason => { result.reason ||= reason; };
  const skip = () => { result.skipped++; protect('有文件未能检查'); };
  if (multipleWindows) protect('另有窗口打开，可能有尚未同步的修改');
  if (imageRoot) protect('已配置共享图片根目录');
  const candidates = new Map();
  if (!file || isNetworkPath(file) || !inside(root, file) || !await localFile(file, root).catch(() => null)) {
    protect('需先将当前文稿保存到工作目录');
  } else {
    const assets = path.join(path.dirname(file), 'assets');
    try {
      if (!(await fs.lstat(assets)).isDirectory() || await fs.realpath(assets) !== assets) throw new Error();
      for (const entry of await fs.readdir(assets, { withFileTypes: true })) {
        if (!entry.isFile() || entry.name.startsWith('.') || !IMAGE_MIME.has(path.extname(entry.name).toLowerCase())) continue;
        const target = path.join(assets, entry.name);
        const stat = await localFile(target, root);
        if (!stat || stat.nlink !== 1) { skip(); continue; }
        candidates.set(entry.name, { name: entry.name, bytes: stat.size, fingerprint: fingerprint(stat) });
        if (candidates.size >= 2000) { result.truncated = true; protect('图片较多，未全部检查'); break; }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') protect('图片目录不可访问或为符号链接');
    }
  }
  const live = new Map();
  const used = new Set();
  // A basename match anywhere is intentionally conservative. Even a link
  // through a different relative root, a draft or a reference definition
  // must protect the file. Read the on-disk and in-memory versions separately.
  function inspect(content) {
    const refs = references(content);
    if (!candidates.size) return refs;
    if (frontMatterImageRoot(content)) protect('文稿指定了图片根目录');
    for (const { src } of [...refs.images, ...refs.links]) {
      if (isRemote(src)) continue;
      const value = safeDecode(src).replace(/\\/g, '/');
      if (/%[0-9a-f]{2}/i.test(value) || isNetworkPath(value)) protect('存在无法排除的其他路径引用');
      if (/^file:/i.test(value)) {
        try {
          const url = new URL(decodeReference(src));
          if (isNetworkFileURL(url) || !inside(root, fileURLToPath(url))) protect('文稿含工作目录外的文件链接');
          else used.add(folded(path.basename(fileURLToPath(url))));
        } catch { protect('文件链接无法解析'); }
      }
      used.add(folded(path.posix.basename(value)));
      used.add(folded(path.posix.basename(value.split(/[?#]/, 1)[0])));
    }
    for (const match of content.matchAll(/(?<![\p{L}\p{N}_-])[\p{L}\p{N}_-]+\.(?:png|jpe?g|gif|webp)\b/giu)) used.add(folded(match[0]));
    return refs;
  }
  for (const doc of open) {
    const refs = inspect(doc.content);
    if (doc.path && doc.local) live.set(doc.path, { content: doc.content, refs });
  }
  let entries = 0, bytes = 0;
  async function walk(dir, depth) {
    if (depth > 12) { skip(); return; }
    const children = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of children) {
      if (++entries > 20000 || result.scanned >= 5000 || bytes > 64 * 1024 * 1024) {
        result.truncated = true; skip(); return;
      }
      const target = path.join(dir, entry.name);
      try {
        if (entry.isSymbolicLink()) { skip(); continue; }
        if (entry.isDirectory()) {
          if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name) || await fs.realpath(target) !== target) { skip(); continue; }
          await walk(target, depth + 1);
          continue;
        }
        if (!entry.isFile() || entry.name.startsWith('.') || !isMarkdownFile(entry.name)) {
          if (entry.name !== '.DS_Store' && !IMAGE_MIME.has(path.extname(entry.name).toLowerCase())) protect('目录含其他类型的文件');
          continue;
        }
        const stat = await localFile(target, root);
        if (!stat || stat.size > MAX_FILE_BYTES) { skip(); continue; }
        bytes += stat.size;
        const source = new TextDecoder('utf8', { fatal: true }).decode(await fs.readFile(target));
        if (source.includes('\0')) { skip(); continue; }
        const edited = live.get(target);
        if (edited && edited.content !== source) inspect(source);
        const refs = edited?.refs ?? inspect(source);
        result.scanned++;
        const item = { path: target, relative: displayPath(path.relative(root, target)) };
        for (const { title, line } of refs.headings) {
          if (result.headings.length >= HEADING_LIMIT) { result.truncated = true; break; }
          if (title.length > 1024) { result.truncated = true; continue; }
          result.headings.push({ path: target, title, line });
        }
        if (refs.tags.length) {
          if (result.tagged.length >= LIMIT || refs.tags.length > 100) result.truncated = true;
          if (result.tagged.length < LIMIT) result.tagged.push({ ...item, tags: refs.tags.slice(0, 100) });
        }
        if (!file || target === file || isNetworkPath(file)) continue;
        for (const { src, line } of refs.links) {
          if (markdownTarget(src, target) !== file) continue;
          if (result.backlinks.length < LIMIT) result.backlinks.push({ ...item, line });
          else result.truncated = true;
          break;
        }
      } catch { skip(); }
    }
  }
  await walk(root, 0);
  for (const candidate of candidates.values()) {
    if (used.has(folded(candidate.name))) continue;
    const managed = /^[\p{L}\p{N}_-]+-[a-f0-9]{8}\.(?:png|jpe?g|gif|webp)$/iu.test(candidate.name);
    result.unused.push({ ...candidate, canTrash: managed && !result.reason });
    if (result.unused.length >= LIMIT) { result.truncated = true; break; }
  }
  return result;
}

// Isolate Markdown parsing and bounded folder traversal from Electron's UI.
function scanWorker(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { ...data, MARKDOWN_FILE, SKIPPED_DIRECTORIES, MAX_FILE_BYTES } });
    const timeout = setTimeout(() => {
      worker.terminate();
      reject(new Error('扫描超时，请选择较小的工作目录。'));
    }, 30000);
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error('扫描未完成，请重新检查。'));
    });
  });
}
if (!isMainThread && workerData?.mode === 'parse') parentPort.postMessage(references(workerData.content));
if (!isMainThread && workerData?.mode === 'folder') scanWorkspace(workerData).then(result => parentPort.postMessage(result));

function registerResources(options) {
  const { handle, getStore, getStores, getRoot, getImageRoot, win, shell, dialog } = options;
  const scans = new WeakMap();
  handle('previewLink', (id, href) => previewLink(getStore(), getRoot(), id, href).catch(() => null));
  function workspace(id) {
    const store = getStore();
    const stores = getStores?.() ?? [store];
    const open = stores.flatMap(s => [...s.documents.values()].map(doc => ({
      id: doc.id, path: doc.path, content: doc.content, local: s === store
    })));
    return { mode: 'folder', file: store.get(id).path, root: getRoot(), open,
      multipleWindows: !getStores || stores.length > 1, imageRoot: getImageRoot?.() };
  }
  handle('scanResources', async (id, scope = 'document') => {
    const store = getStore();
    if (scope === 'document') return scanDocument({ ...store.get(id) }, options);
    if (scope !== 'folder') throw new Error('无效的检查范围。');
    const request = workspace(id);
    const result = await scanWorker(request);
    const candidates = new Map();
    result.unused = result.unused.map(candidate => {
      const token = randomUUID();
      candidates.set(token, candidate);
      return { token, name: candidate.name, bytes: candidate.bytes, canTrash: candidate.canTrash };
    });
    scans.set(store, { candidates, root: request.root, file: request.file, id });
    return result;
  });
  handle('resourceAction', async (id, token, action) => {
    const store = getStore(), scan = scans.get(store), candidate = scan?.candidates.get(token);
    const valid = () => candidate && scans.get(store) === scan && scan.id === id && scan.root === getRoot() && scan.file === store.get(id).path;
    const stale = new Error('文件或引用已变化，请刷新后再试。');
    if (!valid()) throw stale;
    const target = path.join(path.dirname(scan.file), 'assets', candidate.name);
    async function verifyFile() {
      const stat = await localFile(target, scan.root);
      if (!stat || stat.nlink !== 1 || fingerprint(stat) !== candidate.fingerprint || !valid()) throw stale;
    }
    await verifyFile();
    if (action === 'reveal') { shell.showItemInFolder(target); return true; }
    if (action !== 'trash' || !candidate.canTrash) throw new Error('只能在文件夹中显示这张图片。');
    const { response } = await dialog.showMessageBox(win(), {
      message: '将“' + candidate.name + '”移到' + TRASH + '？',
      detail: target + '\n未在工作目录和打开的文稿中找到引用。目录外的文稿或旧版本仍可能使用它，请确认后继续。',
      buttons: ['取消', '移到' + TRASH], defaultId: 0, cancelId: 0
    });
    if (response !== 1) return false;
    const request = workspace(id);
    const refreshed = await scanWorker(request);
    if (!refreshed.unused.some(item => item.canTrash && item.name === candidate.name && item.fingerprint === candidate.fingerprint)) throw stale;
    await verifyFile();
    if (getStores().length !== 1 || getImageRoot?.() || request.open.length !== store.documents.size ||
        request.open.some(item => item.content !== store.documents.get(item.id)?.content || item.path !== store.documents.get(item.id)?.path)) throw stale;
    scans.delete(store);
    await shell.trashItem(target);
    return true;
  });
}

module.exports = { registerResources, resourceFilename, references, scanDocument, scanWorkspace, scanWorker, previewLink };
