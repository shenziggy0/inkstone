import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Desk, pruneUnsavedAssets } from '../electron/desk.cjs';
import { DocumentStore } from '../electron/store.cjs';
import { documentHref } from '../src/completions.js';
import { EditorState } from '@codemirror/state';
import { foldSection, folds, sectionRange } from '../src/sections.js';
import { parser } from '../src/markdown.js';

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'inkstone-desk-'));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  const desk = new Desk(dir);
  await desk.load();
  const store = new DocumentStore(path.join(dir,'recovery'),{unsavedAssetsDirectory:path.join(dir,'unsaved-assets')});
  return {dir,desk,store};
}

test('草稿保留图片、续写提示和位置，同一草稿只能被一个窗口接管', async t => {
  const {dir,desk,store} = await setup(t);
  const text = '墨页\n\n![图](assets/leaf.png)\n';
  const {id} = store.create(text);
  const assets = path.join(dir,'unsaved-assets',id,'assets');
  await fs.mkdir(assets,{recursive:true});
  const bytes = await fs.readFile(new URL('../docs/assets/logo-256.png',import.meta.url));
  await fs.writeFile(path.join(assets,'leaf.png'),bytes);
  await store.updateWritingNote(id,{type:'add',text:'核对配图',anchor:{from:0,to:2,quote:'墨页',prefix:'',suffix:'\n'}});
  await desk.track(store.get(id),{cursor:2,line:1,scroll:21},2);
  await desk.park(store,id);
  assert.deepEqual(await store.recoverAll(),[]);
  const other = new DocumentStore(path.join(dir,'recovery/window-2'));
  const overview = await desk.overview(store,[]);
  assert.equal(overview.drafts[0].notes[0].text,'核对配图');
  const attempts = await Promise.allSettled([desk.resume(store,id),desk.resume(other,id)]);
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
  assert.match(attempts.find(r=>r.status==='rejected').reason.message, /其他窗口/);
  assert.equal(Number(store.documents.has(id)) + Number(other.documents.has(id)), 1);
  const reopened = attempts.find(r=>r.status==='fulfilled').value;
  assert.equal(reopened.content,text);
  assert.equal(reopened.desk.cursor,2);
  assert.deepEqual(await fs.readFile(path.join(assets,'leaf.png')),bytes);
  const recovered = await store.recoverAll(true);
  assert.equal(recovered[0].content,text);
  assert.equal((await store.listWritingNotes(recovered[0].id))[0].text,'核对配图');
  await assert.rejects(desk.resume(store,'../settings'),/无效/);
});

test('写作台只保存索引，移动目录后保留收藏、固定、进度，统计不重复累计', async t => {
  const {dir,desk,store} = await setup(t);
  const file = path.join(dir,'随笔.md');
  await fs.writeFile(file,'私密段落内容');
  const doc = await store.open(file);
  await desk.flag(doc,'favorite',true);
  await desk.flag(doc,'pinned',true);
  await Promise.all([desk.track(doc,{cursor:1,scroll:50},9),desk.track(doc,{cursor:4,scroll:75},0)]);
  const target = path.join(dir,'新名称.md');
  await fs.rename(doc.path,target);
  await desk.move(doc.path,target);
  const restored = new Desk(dir);
  await restored.load();
  const data = await restored.overview(store,[]);
  assert.equal(data.files[0].favorite,true);
  assert.equal(data.files[0].pinned,true);
  assert.equal(data.files[0].cursor,4);
  assert.equal(data.files[0].scroll,75);
  assert.equal(Object.values(data.days).reduce((sum,n)=>sum+n,0),9);
  assert.ok(!(await fs.readFile(desk.index,'utf8')).includes('私密段落'));
  await assert.rejects(desk.park(store,doc.id),/未命名/);
});

test('跨目录引用使用可移植 Markdown，并编码路径中的语法字符', () => {
  assert.equal(documentHref('/work/notes/日记.md','/work/书 稿/a#(x).md'),'../%E4%B9%A6%20%E7%A8%BF/a%23%28x%29.md');
  assert.equal(documentHref('C:\\docs\\one.md','C:\\docs\\two.md'),'two.md');
  assert.equal(documentHref('C:\\one.md','D:\\two.md'),null);
});

test('章节折叠忽略围栏中的标题，跳入隐藏内容时自动展开，文稿保持原样', () => {
  const source = '# 甲\n\n```md\n# 假标题\n```\n\n## 乙\n\n段落\n\n# 丙';
  let state = EditorState.create({doc:source,extensions:[folds]});
  const range = sectionRange(state.doc,parser.parse(source,{}),1);
  assert.equal(range.end,10);
  state = state.update({effects:foldSection.of(range)}).state;
  assert.equal(state.field(folds).length,1);
  state = state.update({selection:{anchor:state.doc.line(9).from}}).state;
  assert.deepEqual(state.field(folds),[]);
  assert.equal(state.doc.toString(),source);
});

test('草稿或恢复目录不能完整扫描时不清理旧图，正常扫描只清理孤立图片', async t => {
  const {dir,desk,store} = await setup(t);
  const active = store.create('带图草稿');
  const old = new Date(Date.now() - 8 * 86400000);
  const createOld = async id => {
    const folder = path.join(dir, 'unsaved-assets', id);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, '图.png'), await fs.readFile(new URL('../docs/assets/logo-256.png', import.meta.url)));
    await fs.utimes(folder, old, old);
    return path.join(folder, '图.png');
  };
  const saved = await createOld(active.id);
  const orphan = await createOld('12345678-1234-4abc-8000-123456789abc');
  await desk.park(store, active.id);
  const backup = path.join(dir, 'drafts-backup');
  await fs.rename(desk.directory, backup);
  await fs.writeFile(desk.directory, '目录暂不可用');
  await assert.rejects(pruneUnsavedAssets(dir));
  await fs.access(saved);
  await fs.access(orphan);
  await fs.unlink(desk.directory);
  await fs.rename(backup, desk.directory);
  const bad = path.join(store.recoveryDirectory,'bad.json');
  await fs.writeFile(bad, '{');
  await assert.rejects(pruneUnsavedAssets(dir));
  await fs.access(orphan);
  await fs.unlink(bad);
  await pruneUnsavedAssets(dir);
  await fs.access(saved);
  await assert.rejects(fs.access(orphan), { code:'ENOENT' });
});

test('接管草稿遇到恢复目录写入失败，保留原稿并允许重试', async t => {
  const {dir,desk,store} = await setup(t);
  const {id} = store.create('待重试的草稿');
  await desk.park(store,id);
  const unavailable = path.join(dir, 'blocked');
  await fs.writeFile(unavailable, '这个文件阻止同名目录创建');
  await assert.rejects(desk.resume(new DocumentStore(unavailable), id));
  assert.equal((await desk.readDraft(id)).content, '待重试的草稿');
  assert.equal((await desk.resume(store,id)).content, '待重试的草稿');
});
