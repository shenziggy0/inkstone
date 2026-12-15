import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import resources from '../electron/resources.cjs';
import assets from '../electron/assets.cjs';
import store from '../electron/store.cjs';

const { references, resourceFilename, scanDocument, scanWorkspace, scanWorker } = resources;
const picture = new URL('../docs/assets/logo-256.png', import.meta.url);
const source = '写作 笔记.md';

async function fixture(t, content = '') {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'inkstone-references-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, source);
  const images = path.join(root, 'assets');
  await fs.mkdir(images);
  await fs.writeFile(file, content);
  return { root, file, images };
}

test('正文、引用定义、HTML 和 tags 属性使用编辑器语法，排除代码、注释和标题标记', () => {
  const result = references(['\uFEFF---', 'tags: [书摘, "阅读"]', '---', '# 正文', '',
    '![图片][ref] #日记/秋天', '[链接][doc]', '`![](ignore.png) #排除`', '',
    '~~~md', '[链接](fake.md)', '~~~', '', '<!-- <img src="hidden.png"> -->', '',
    '<img src="a&amp;b.png">', '', '[ref]: 1.png', '[doc]: ABC.md#top'].join('\r\n'));
  assert.deepEqual(result.tags, ['书摘', '阅读', '日记/秋天']);
  assert.deepEqual(result.images.map(ref => ref.src), ['1.png', 'a&b.png']);
  assert.deepEqual(result.links, [{ src: 'ABC.md#top', line: 7 }]);
  assert.deepEqual(references('---\ntags:\n  - 山川\n  - 河流\n---').tags, ['山川', '河流']);
});

test('文档画廊检查真实的根目录、中文路径和断链，拒绝网络路径并跳过远程资源', async t => {
  const { file, images } = await fixture(t);
  await fs.copyFile(picture, path.join(images, '黄 昏.png'));
  const doc = {
    path: file, content: ['---', 'typora-root-url: assets', '---',
      '![](/黄%20昏.png)', '![](/../lost.png)', '![](https://example.invalid/a.jpg)',
      '![](file://invalid.invalid/path.jpg)', '[本地](写作%20笔记.md#目录)',
      '[缺失](not-found.markdown)', '[网页](https://example.invalid/notes.md)'].join('\n')
  };
  const result = await scanDocument(doc, {
    resolveAsset: (doc, src, imageRoot) => assets.resolveAssetFile(src, { documentPath: doc.path, imageRoot }),
    resourcePath: doc => doc.path
  });
  assert.equal(result.remote, 1);
  assert.equal(result.images.length, 1);
  assert.equal(result.images[0].bytes, (await fs.stat(picture)).size);
  assert.deepEqual(result.broken.map(i => i.line), [5, 7, 9]);
});

test('文件夹扫描包含实时修改和其他窗口草稿，同时保护磁盘版本和 HTML 引用', async t => {
  const { file, root, images } = await fixture(t, '![图](assets/old.png)');
  for (const name of ['old.png', 'new.png', '草 稿.png', 'raw.png', 'sample-a0001234.png', 'user.png']) {
    await fs.copyFile(picture, path.join(images, name));
  }
  await fs.mkdir(path.join(root, '摘录'));
  const ref = path.join(root, '摘录', '晚霞.mdown');
  await fs.writeFile(ref, '<img src="../assets/raw.png">\n\n#磁盘版本');
  const storage = (await fixture(t)).root;
  const docs = new store.DocumentStore(path.join(storage, 'first'));
  const current = await docs.open(file);
  const other = await docs.open(ref);
  await docs.update(current.id, '![](assets/new.png)');
  await docs.update(other.id, '#未保存\n[记录](../写作%20笔记.md#片段)');
  const drafts = new store.DocumentStore(path.join(storage, 'second'));
  const unsaved = drafts.create('![](' + pathToFileURL(path.join(images, '草 稿.png')).href + ')');
  const open = [...docs.documents.values()].map(doc => ({ ...doc, local: true }));
  const request = { mode: 'folder', file, root, open: [...open, unsaved] };
  const report = await scanWorker({ ...request, multipleWindows: true });
  assert.equal(report.scanned, 2);
  assert.equal(report.skipped, 0);
  assert.deepEqual(report.backlinks.map(item => [item.relative.normalize('NFC'), item.line]), [['摘录/晚霞.mdown', 2]]);
  assert.deepEqual(report.tagged.map(item => item.tags), [['未保存']]);
  assert.deepEqual(report.unused.map(item => item.name).sort(), ['sample-a0001234.png', 'user.png']);
  assert.ok(report.unused.every(item => !item.canTrash));
  const clean = await scanWorkspace(request);
  assert.deepEqual(clean.unused.filter(item => item.canTrash).map(item => item.name), ['sample-a0001234.png']);
  await fs.writeFile(path.join(root, '新增.md'), '![](assets/sample-a0001234.png)');
  assert.deepEqual((await scanWorkspace(request)).unused.map(item => item.name), ['user.png']);
});

test('无法排除引用时只允许定位，跳过符号链接与目录外图片', async t => {
  const { root, file, images } = await fixture(t);
  const candidate = path.join(images, 'image-aaaaaaaa.png');
  await fs.copyFile(picture, candidate);
  const scan = patch => scanWorkspace({ root, file, ...patch });
  const protectedScan = async patch => assert.deepEqual((await scan(patch)).unused.map(i => i.canTrash), [false]);
  await protectedScan({ imageRoot: '.' });
  await protectedScan({ open: [{ content: '---\ntypora-root-url: ./assets\n---' }] });
  await fs.writeFile(path.join(root, '损坏.md'), Buffer.from([0xff]));
  await protectedScan();
  assert.equal((await scan()).skipped, 1);
  assert.deepEqual((await scan({ file: null })).unused, []);
  assert.deepEqual((await scan({ file: path.join(root, '..', 'note.md') })).unused, []);
  await assert.rejects(scan({ root: '//invalid.invalid/docs' }), /本地文稿/);
  if (process.platform !== 'win32') {
    const external = await fixture(t);
    await fs.copyFile(picture, path.join(external.images, 'secret.png'));
    await fs.symlink(path.join(external.images, 'secret.png'), path.join(images, 'alias.png'));
    await protectedScan();
    await fs.rename(images, path.join(root, 'moved'));
    await fs.symlink(external.images, images);
    assert.deepEqual((await scan()).unused, []);
  }
});

test('文件名按文档分组，拖动后的图片仍可跟随另存为迁移', async t => {
  const { root, file, images } = await fixture(t);
  const name = resourceFilename('image', 'PNG', file);
  assert.match(name, /^写作-笔记-image-[a-f0-9]{8}\.png$/);
  assert.ok(Buffer.byteLength(resourceFilename('🖼'.repeat(200), 'jpeg', file)) < 255);
  assert.throws(() => resourceFilename('image', '../exe', file));
  await fs.copyFile(picture, path.join(images, name));
  const dest = path.join(root, 'new');
  await fs.mkdir(dest);
  const content = `![图](assets/${name} "inkstone-width:180")`;
  const moved = await store.syncAssets(content, file, path.join(dest, '笔记.md'));
  assert.equal(moved.copied, 1);
  assert.deepEqual(await fs.readFile(path.join(dest, 'assets', name)), await fs.readFile(picture));
  assert.equal(moved.content, content);
});

test('本地链接预览只读同一目录树内的文稿，优先显示未保存的内容', async t => {
  const { root, file } = await fixture(t);
  const external = await fixture(t, '不应预览');
  const docs = new store.DocumentStore(path.join(external.root, 'editor'));
  const current = await docs.open(file);
  const preview = href => resources.previewLink(docs, root, current.id, href);
  const other = path.join(root, '其他.md');
  await fs.writeFile(other, '---\ntitle: 测试\n---\n正文');
  assert.equal((await preview('其他.md#正文')).excerpt, '正文');
  await docs.update((await docs.open(other)).id, '实时预览');
  assert.equal((await preview(encodeURIComponent('其他.md'))).excerpt, '实时预览');
  for (const href of ['//invalid.invalid/file.md', 'file://invalid.invalid/a.md', pathToFileURL(external.file).href,
    '../' + path.basename(external.root) + '/' + source, 'https://invalid.invalid/a.md', 'assets/test.png']) {
    assert.equal(await preview(href), null);
  }
  if (process.platform !== 'win32') {
    await fs.symlink(external.file, path.join(root, 'alias.md'));
    assert.equal(await preview('alias.md'), null);
    await fs.symlink(external.root, path.join(root, 'alias-dir'));
    assert.equal(await preview('alias-dir/' + source), null);
  }
});

test('改名只定位精确的直接相对链接，保留标题和锚点，编辑器可一次撤销', async () => {
  const { linkRepairChanges } = await import('../src/link-tools.js');
  const { EditorState } = await import('@codemirror/state');
  const { history, undo } = await import('@codemirror/commands');
  const source = ['---', 'url: [甲](../旧.md)', '---', '', '[正文](../旧.md#段落 "标题") [乙](<../%E6%97%A7.md>)', '',
    '![图](../旧.md)', '`[代码](../旧.md)`', '', '~~~md', '[测试](../旧.md)', '~~~', '', '<!-- [甲](../旧.md) -->',
    '', '[绝对](/笔记/旧.md)', '[其他](旧.md)', '[网络](https://example.invalid/旧.md)'].join('\n');
  const edits = linkRepairChanges(source, '/笔记/日记/今天.md', '/笔记/旧.md', '/笔记/新 名.md');
  assert.equal(edits.length, 2);
  let state = EditorState.create({ doc: source, extensions: [history()] });
  state = state.update({ changes: edits.map(({from, to, insert}) => ({from, to, insert})) }).state;
  assert.ok(state.doc.toString().includes('[正文](../%E6%96%B0%20%E5%90%8D.md#段落 "标题") [乙](<../%E6%96%B0%20%E5%90%8D.md>)'));
  assert.equal(undo({state, dispatch: tr => { state = tr.state; }}), true);
  assert.equal(state.doc.toString(), source);
  const moved = linkRepairChanges('[资料](../assets/file.md)', 'C:/notes/日记/today.md', 'C:/notes/assets', 'C:/notes/new', true);
  assert.equal(moved[0].insert, '../new/file.md');
  assert.deepEqual(linkRepairChanges('[资料](file.md)', 'C:/notes/new/today.md', 'C:/notes/assets', 'C:/notes/new', true), []);
});

test('跨文档标题索引使用实时文稿的真实 ATX、Setext 标题及行号，排除代码并限制结果量', async t => {
  const { root, file } = await fixture(t, '# 磁盘内容');
  const content = '---\ntitle: 属性\n---\n# 第一节\n\n第二节\n---\n\n~~~md\n# 示例\n~~~';
  const request = { root, file, open: [{ path: file, local: true, content }] };
  const result = await scanWorker({ mode: 'folder', ...request });
  assert.deepEqual(result.headings, [{ path: file, title: '第一节', line: 4 }, { path: file, title: '第二节', line: 6 }]);
  request.open[0].content = '# 目录\n'.repeat(2001);
  const capped = await scanWorkspace(request);
  assert.equal(capped.headings.length, 2000);
  assert.equal(capped.truncated, true);
});
