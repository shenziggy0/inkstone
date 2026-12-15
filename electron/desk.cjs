// The desk index contains no manuscript text. Parked drafts use the same
// records as crash recovery, in a separate directory outside its startup scan.
const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite } = require('./store.cjs');
const { isNetworkPath } = require('./assets.cjs');
const { storedNotes } = require('./writing-notes.cjs');

const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const local = file => typeof file === 'string' && path.isAbsolute(file) && !isNetworkPath(file);
const integer = number => Number.isSafeInteger(number) && number >= 0 ? number : 0;
function position(view) {
  return { cursor: integer(view?.cursor), scroll: integer(view?.scroll), line: integer(view?.line) };
}

class Desk {
  constructor(directory) {
    this.directory = path.join(directory, 'drafts');
    this.index = path.join(directory, 'desk.json');
    this.files = new Map();
    this.resuming = new Set();
    this.days = {};
    this.pending = Promise.resolve();
  }
  async load() {
    await fs.mkdir(this.directory, { recursive: true });
    const raw = await fs.readFile(this.index, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!raw) return;
    const data = JSON.parse(raw);
    for (const item of data.files || []) {
      if (local(item.path)) this.files.set(item.path, { ...position(item), path: item.path,
        favorite: !!item.favorite, pinned: !!item.pinned, updated: integer(item.updated), notes: !!item.notes });
    }
    for (const [key, value] of Object.entries(data.days || {})) {
      if (/^\d{4}-\d\d-\d\d$/.test(key)) this.days[key] = integer(value);
    }
  }
  persist() {
    // Coalesce writes from multiple windows without letting an earlier
    // atomic replacement overtake a later snapshot.
    if (this.scheduled) return this.scheduled;
    this.pending = this.scheduled = this.pending.catch(() => {}).then(async () => {
      this.scheduled = null;
      const files = [...this.files.values()].sort((a, b) => b.updated - a.updated)
        .filter((file, i) => i < 150 || file.favorite || file.pinned || file.notes);
      this.files = new Map(files.map(item => [item.path, item]));
      await atomicWrite(this.index, JSON.stringify({ files, days: this.days }));
    });
    return this.pending;
  }
  async track(doc, view, count) {
    if (count > 0 && integer(count) <= 20 * 1024 * 1024) {
      const date = new Date();
      const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
      this.days[day] = (this.days[day] || 0) + integer(count);
    }
    if (local(doc.path)) {
      this.files.set(doc.path, { ...this.files.get(doc.path), ...position(view), path: doc.path, updated: Date.now() });
    } else doc.draftView = position(view);
    if (doc.path || count) await this.persist();
  }
  async flag(doc, flag, value) {
    if (!local(doc.path) || !['favorite','pinned','notes'].includes(flag)) throw new Error('请先保存文稿。');
    const entry = this.files.get(doc.path) || { path: doc.path, updated: Date.now() };
    this.files.set(doc.path, { ...entry, [flag]: !!value });
    await this.persist();
    return this.files.get(doc.path);
  }
  async move(from, to) {
    if (!from || from === to) return;
    for (const [file, entry] of [...this.files]) {
      if (file !== from && !file.startsWith(from + path.sep)) continue;
      const target = to + file.slice(from.length);
      this.files.delete(file);
      this.files.set(target, { ...entry, path: target });
    }
    await this.persist();
  }
  async park(store, id) {
    return store.serial(id, async () => {
      const doc = store.get(id);
      if (doc.path || doc.sourcePath || !doc.dirty || !idPattern.test(id)) throw new Error('只能将未命名的草稿放入草稿箱。');
      if (doc.writingNoteTransfers?.length) throw new Error('请先另存为文件，保留待迁移的续写提示。');
      await store.recover(doc);
      const recovery = path.join(store.recoveryDirectory, id + '.json');
      // Rename is the commit point. Before it, normal recovery still owns the
      // text and images. After it, the draft owns them with the same UUID.
      await fs.rename(recovery, path.join(this.directory, id + '.json'));
      store.documents.delete(id);
      return { path: null, parked: true };
    });
  }
  async readDraft(id) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('无效的草稿编号。');
    const file = path.join(this.directory, id + '.json');
    const stat = await fs.lstat(file);
    if (!stat.isFile()) throw new Error('草稿文件无效。');
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    if (record.id !== id || record.sourcePath || record.path || typeof record.content !== 'string') throw new Error('草稿无法读取。');
    return { ...record, writingNotes: storedNotes(record.writingNotes || []) };
  }
  async resume(store, id) {
    // All windows share this desk. On Windows two simultaneous renames can
    // both succeed on the same open file, so claim the ID before any I/O.
    if (this.resuming.has(id)) throw new Error('其他窗口正在打开此草稿。');
    this.resuming.add(id);
    try {
      const record = await this.readDraft(id);
      const file = path.join(this.directory, id + '.json');
      await fs.mkdir(store.recoveryDirectory, { recursive: true });
      await fs.rename(file, path.join(store.recoveryDirectory, id + '.json'));
      const doc = { id, name: record.name, content: record.content, savedContent: '', version: null, path: null,
        sourcePath: null, dirty: true, recovered: !!record.recovered, writingNotes: record.writingNotes };
      store.documents.set(id, doc);
      return { ...store.public(doc), desk: position(record.draftView) };
    } finally {
      this.resuming.delete(id);
    }
  }
  async overview(store, recent) {
    const drafts = [];
    let unreadable = 0;
    for (const name of await fs.readdir(this.directory)) {
      if (!name.endsWith('.json')) continue;
      try {
        const record = await this.readDraft(name.slice(0, -5));
        const title = record.draftTitle?.replace(/\.md$/i, '') || record.content.trimStart().split('\n',1)[0].replace(/^#+\s*/, '').slice(0, 80) || record.name;
        drafts.push({ id: record.id, name: title, updated: Date.parse(record.updatedAt),
          notes: record.writingNotes.filter(n => !n.done).map(({id,text}) => ({id,text})) });
      } catch { unreadable++; }
    }
    const files = [];
    const paths = new Set([...recent.map(file => file.path), ...[...this.files.values()]
      .filter(file => file.favorite || file.pinned || file.notes).map(file => file.path)]);
    const keys = await store.listWritingNoteKeys();
    for (const file of paths) {
      const key = store.historyKey({path:file});
      const notes = keys.has(key) ? await store.readWritingNotes(key).catch(() => []) : [];
      files.push({ ...this.files.get(file), path: file, name: path.basename(file),
        notes: notes.filter(n => !n.done).map(({id,text}) => ({id,text})) });
    }
    return { files, drafts: drafts.sort((a,b) => b.updated - a.updated), unreadable, days: this.days };
  }
}
// Clean up only when the complete ownership scan succeeds. Missing folders
// are normal on first launch. Any other read failure must stop deletion.
async function pruneUnsavedAssets(userData) {
  async function entries(directory) {
    try { return await fs.readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  const base = path.join(userData, 'unsaved-assets');
  const candidates = (await entries(base)).filter(item => item.isDirectory() && idPattern.test(item.name));
  if (!candidates.length) return;
  const referenced = new Set();
  async function collect(directory) {
    for (const entry of await entries(directory)) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() && entry.name.startsWith('window-')) await collect(file);
      if (!entry.name.endsWith('.json')) continue;
      if (!entry.isFile()) throw new Error('草稿记录不是普通文件。');
      referenced.add(entry.name.slice(0,-5));
      // Legacy records may store a different ID from the filename.
      const record = JSON.parse(await fs.readFile(file, 'utf8'));
      if (record?.id) referenced.add(record.id);
    }
  }
  await collect(path.join(userData,'recovery'));
  await collect(path.join(userData,'drafts'));
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const { name } of candidates) {
    if (referenced.has(name)) continue;
    const directory = path.join(base, name);
    const stat = await fs.lstat(directory);
    if (stat.isDirectory() && stat.mtimeMs <= cutoff) await fs.rm(directory, { recursive:true, force:true });
  }
}

module.exports = { Desk, pruneUnsavedAssets };
