import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { searchFolder, searchText, buildMatcher, validateEntryName, listSearchFiles, isMarkdownFile } from '../electron/search.cjs';
import { inside } from '../electron/store.cjs';

test('literal search finds every occurrence in a line', () => {
  const matcher = buildMatcher('笔记');
  const matches = searchText('# 笔记\n\n这是笔记，另一处笔记。\n', matcher);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].line, 1);
  assert.equal(matches[1].line, 3);
  assert.deepEqual(matches[1].ranges, [[2, 4], [8, 10]]);
  assert.equal(matches[1].column, 3, 'column 是 1 起的列号');
});

test('case-sensitive matching can be switched on, and regex is opt-in', () => {
  const source = 'Inkstone inkstone INKSTONE\n';
  assert.equal(searchText(source, buildMatcher('inkstone'))[0].ranges.length, 3);
  assert.equal(searchText(source, buildMatcher('inkstone', { caseSensitive: true }))[0].ranges.length, 1);
  const regex = searchText('a1 b22 c333\n', buildMatcher('b\\d+', { regex: true }));
  assert.deepEqual(regex[0].ranges, [[3, 6]]);
  assert.throws(() => buildMatcher('a+(', { regex: true }), SyntaxError);
  const literal = searchText('x a+(y\n', buildMatcher('a+('));
  assert.deepEqual(literal[0].ranges, [[2, 5]]);
});

test('invalid folder regex is rejected before examining documents', async () => {
  const drafts = [{ documentId: 'draft-1', name: '清单', content: '[待办]' }];
  await assert.rejects(searchFolder(null, '[', { regex: true, drafts }), SyntaxError);
  assert.equal((await searchFolder(null, '[', { drafts })).total, 1);
});

test('long lines are windowed around the first match', () => {
  const line = `${'前'.repeat(400)}命中${'后'.repeat(400)}`;
  const matches = searchText(line, buildMatcher('命中'));
  assert.ok(matches[0].text.length <= 242, `片段应被截断，实际 ${matches[0].text.length}`);
  const [from, to] = matches[0].ranges[0];
  assert.equal(matches[0].text.slice(from, to), '命中', '截断后高亮区间必须仍然指向命中的文字');
});

test('per-file and total limits cap a very repetitive file', () => {
  const matches = searchText('命中\n'.repeat(100), buildMatcher('命中'), { maxPerFile: 5 });
  assert.equal(matches.length, 5);
});

test('folder search groups matches, skips node_modules and oversized files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-search-'));
  try {
    await fs.writeFile(path.join(root, 'a.md'), '# 甲\n\n共同关键词\n');
    await fs.mkdir(path.join(root, 'sub'));
    await fs.writeFile(path.join(root, 'sub', 'b.markdown'), '共同关键词 在这里\n共同关键词 再来一次\n');
    await fs.mkdir(path.join(root, 'node_modules'));
    await fs.writeFile(path.join(root, 'node_modules', 'skip.md'), '共同关键词\n');
    await fs.mkdir(path.join(root, '.git'));
    await fs.writeFile(path.join(root, '.git', 'skip.md'), '共同关键词\n');
    await fs.writeFile(path.join(root, 'big.md'), `共同关键词\n${'x'.repeat(5 * 1024 * 1024)}`);
    await fs.writeFile(path.join(root, 'notes.txt'), 'nothing here\n');
    await fs.writeFile(path.join(root, 'c.qmd'), '共同关键词 qmd\n');
    await fs.writeFile(path.join(root, 'd.rmd'), '共同关键词 rmd\n');
    await fs.writeFile(path.join(root, 'e.mdx'), '共同关键词 mdx\n');
    await fs.writeFile(path.join(root, 'f.apib'), '共同关键词 apib\n');
    await fs.writeFile(path.join(root, 'notes.text'), '共同关键词 text\n');
    await fs.writeFile(path.join(root, 'not-doc.json'), '共同关键词 json\n');

    const result = await searchFolder(root, '共同关键词');
    assert.equal(result.cancelled, false);
    const names = result.files.map(file => file.relative).sort();
    assert.deepEqual(names, ['a.md', 'c.qmd', 'd.rmd', 'e.mdx', 'f.apib', 'notes.text', 'sub/b.markdown']);
    assert.equal(result.skippedLarge, 1);
    assert.ok(!names.some(name => name.includes('node_modules') || name.includes('.git') || name.endsWith('.json')), 'node_modules / .git / 非文档文件不参与');
    const sub = result.files.find(file => file.relative === 'sub/b.markdown');
    assert.equal(sub.matches.length, 2);
    assert.equal(result.total, 8);

    const regex = await searchFolder(root, '共同关键[词]', { regex: true });
    assert.deepEqual(regex.files, result.files);
    assert.equal(regex.skippedLarge, 1);
    assert.equal(regex.skippedSlow, 0);

    // A file over the size limit is skipped even when it matches.
    const limited = await searchFolder(root, '共同关键词', { maxFileBytes: 16 });
    assert.deepEqual(limited.files.map(file => file.relative), []);
    assert.equal((await listSearchFiles(root)).some(file => file.endsWith('big.md')), true, '扫描仍会列出该文件，读取时按大小跳过');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a slow regex line times out and the next line can still match', async () => {
  const drafts = [{ documentId: 'draft-1', name: '草稿', content: `${'a'.repeat(4096)}!\nneedle` }];
  const result = await searchFolder(null, '^(a+)+$|needle', { regex: true, drafts });
  assert.equal(result.skippedSlow, 1);
  assert.equal(result.total, 1);
  assert.deepEqual(result.files[0].matches, [{ line: 2, column: 1, text: 'needle', ranges: [[0, 6]] }]);
});

test('slow worker startup and message dispatch do not consume the matching budget', () => {
  // Delay the real worker's startup and then its first event-loop turn, when
  // the match message has already been sent but matching has not yet begun.
  const preload = `import { isMainThread } from 'node:worker_threads';
    if (!isMainThread) {
      await new Promise(resolve => setTimeout(resolve, 350));
      setImmediate(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 350));
    }`;
  const run = `const { searchFolder } = require('./electron/search.cjs');
    const drafts = [{ documentId: '山路', name: '山路', content: '溪边有石阶。' }];
    searchFolder(null, '石[阶]', { regex: true, drafts })
      .then(result => console.log(JSON.stringify([result.total, result.skippedSlow])));`;
  const output = execFileSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(preload), '-e', run],
    { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), [1, 0]);
});

test('cancelling during a regex match stops before the next line', async () => {
  const token = { cancelled: false };
  const drafts = [{ documentId: 'draft-1', name: '草稿', content: `${'a'.repeat(4096)}!\nneedle` }];
  const pending = searchFolder(null, '^(a+)+$|needle', { regex: true, drafts, token });
  setTimeout(() => { token.cancelled = true; }, 10);
  const result = await pending;
  assert.equal(result.cancelled, true);
  assert.equal(result.total, 0);
  assert.equal(result.skippedSlow, 0);
});

test('unsaved editor content overrides the bytes on disk', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-search-'));
  try {
    const file = path.join(root, 'draft.md');
    await fs.writeFile(file, '磁盘上的旧内容\n');
    const overrides = new Map([[file, '编辑器里的新内容\n']]);
    const stale = await searchFolder(root, '旧内容');
    assert.equal(stale.total, 1);
    const fresh = await searchFolder(root, '新内容', { overrides });
    assert.equal(fresh.total, 1, '未保存的编辑内容必须可被搜索到');
    assert.equal(fresh.files[0].path, file);
    const gone = await searchFolder(root, '旧内容', { overrides });
    assert.equal(gone.total, 0, '覆盖后磁盘旧内容不应再命中');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('a cancelled token stops the walk', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-search-'));
  try {
    for (let index = 0; index < 6; index++) await fs.writeFile(path.join(root, `f${index}.md`), '关键词\n');
    const token = { cancelled: false };
    const result = await searchFolder(root, '关键词', { token });
    assert.equal(result.cancelled, false);
    const cancelled = { cancelled: true };
    const stopped = await searchFolder(root, '关键词', { token: cancelled });
    assert.equal(stopped.cancelled, true);
    assert.equal(stopped.files.length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('file names are validated with Chinese reasons', () => {
  assert.deepEqual(validateEntryName('笔记 一'), { ok: true, name: '笔记 一' });
  assert.equal(validateEntryName('').ok, false);
  assert.equal(validateEntryName('   ').ok, false);
  assert.match(validateEntryName('a/b').error, /不能包含/);
  assert.match(validateEntryName('a:b').error, /不能包含/);
  assert.match(validateEntryName('a?b').error, /不能包含/);
  assert.match(validateEntryName('CON').error, /保留名称/);
  assert.match(validateEntryName('con.md').error, /保留名称/);
  assert.match(validateEntryName('LPT1.txt').error, /保留名称/);
  assert.match(validateEntryName('结尾.').error, /句点/);
  assert.match(validateEntryName('.hidden').error, /句点开头/);
  assert.match(validateEntryName('..').error, /不能是/);
});

test('the inside() boundary rejects paths outside the opened folder', () => {
  const root = path.resolve('/workspace/notes');
  assert.equal(inside(root, path.join(root, 'a.md')), true);
  assert.equal(inside(root, root), true);
  assert.equal(inside(root, path.resolve('/workspace/notes-other/a.md')), false);
  assert.equal(inside(root, path.resolve('/workspace')), false);
  assert.equal(inside(root, path.resolve('/etc/passwd')), false);
});

test('folder search can find a pathless draft without an open folder', async () => {
  const drafts = [{ documentId: 'draft-1', name: '行李清单', content: '# 行李清单\n\n带望远镜。' }];
  const result = await searchFolder(null, '望远镜', { drafts });
  assert.equal(result.total, 1);
  assert.equal(result.files[0].documentId, 'draft-1');
  assert.equal(result.files[0].matches[0].line, 3);
  assert.equal(result.files[0].matches[0].column, 2);
  assert.equal((await searchFolder(null, '望远镜')).total, 0);
});

test('search recognises all 13 Markdown extensions and both plain-text extensions', () => {
  for (const extension of ['md', 'markdown', 'mmd', 'mdown', 'mkd', 'mdwn', 'mdtxt', 'mdtext', 'rmarkdown', 'rmd', 'apib', 'qmd', 'mdx', 'txt', 'text']) {
    assert.equal(isMarkdownFile(`note.${extension}`), true, `.${extension} 应可搜索`);
    assert.equal(isMarkdownFile(`NOTE.${extension.toUpperCase()}`), true);
  }
  for (const name of ['image.png', 'data.csv', 'script.js', 'note.md.bak']) assert.equal(isMarkdownFile(name), false);
});

test('零宽正则按码点前进，行首缩进、表情和行尾的选区宽度为零', () => {
  const matches = pattern => searchText(' 😀甲', buildMatcher(pattern, { regex: true }))[0];
  assert.deepEqual(matches('(?=.)|$').ranges, [[0, 0], [1, 1], [3, 3], [4, 4]]);
  assert.deepEqual(matches('(?=😀)').ranges, [[0, 0]]);
  assert.deepEqual(matches('😀').ranges, [[0, 2]]);
  assert.deepEqual(matches('.$').ranges, [[2, 3]]);
  assert.deepEqual(searchText('', buildMatcher('^$', { regex: true }))[0].ranges, [[0, 0]]);
});
