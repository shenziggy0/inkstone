import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { savePublication, cardArchive, cardPageHTML } from '../electron/publish.cjs';

test('博客草稿另存为本地 Markdown，拒绝覆盖源文件或它的硬链接', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-draft-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, '手记.md');
  const link = path.join(folder, '其他名称.md');
  const output = path.join(folder, '手记-博客草稿.md');
  const source = '# 手记\n\n今天的摘录。';
  const draft = '---\ndraft: true\ntitle: 手记\n---\n' + source;
  await fs.writeFile(file, source);
  await fs.link(file, link);
  for (const target of [file, link]) {
    await assert.rejects(savePublication({ path: file }, target, 'md', draft), /不能覆盖原稿/);
  }
  for (const target of [file + '.html', '//invalid/share/file.md']) {
    await assert.rejects(savePublication({ path: file }, target, 'md', draft), /本地/);
  }
  assert.equal(await savePublication({ path: file }, output, 'md', draft), output);
  assert.equal(await fs.readFile(output, 'utf8'), draft);
  assert.equal(await fs.readFile(file, 'utf8'), source);
});

test('图文卡片压缩包保留 PNG 原始字节，文件名按页码排序', async () => {
  const png = await fs.readFile(new URL('../build/icon.png', import.meta.url));
  const small = await fs.readFile(new URL('../docs/assets/logo-256.png', import.meta.url));
  const files = unzipSync(await cardArchive([png, small]));
  assert.deepEqual(Object.keys(files), ['01.png', '02.png']);
  assert.deepEqual(Buffer.from(files['01.png']), png);
  assert.deepEqual(Buffer.from(files['02.png']), small);
  assert.equal(cardPageHTML('<body><p>第二页</p></body>', 1), '<body style="--card-page:1"><p>第二页</p></body>');
});

test('本地 Astro 文章仅写入指定仓库，保护同名文稿，拒绝遗留相对图片', async t => {
  const { writeBlogPost } = await import('../electron/publish.cjs');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-astro-'));
  t.after(() => fs.rm(root, {recursive:true,force:true}));
  const post = '---\ndraft: true\ntitle: "湖面"\nslug: "lake"\ntags: ["游记"]\n---\n# 湖面\n';
  await assert.rejects(writeBlogPost(root,post,'lake'), /根目录/);
  const folder = path.join(root,'src/content/posts');
  await fs.mkdir(folder, {recursive:true});
  await assert.rejects(writeBlogPost(root,post+'![图](assets/a.png)','lake'), /本地配图/);
  const file = await writeBlogPost(root,post,'lake');
  assert.equal(await fs.readFile(file,'utf8'),post.replace('draft: true','draft: false'));
  await assert.rejects(writeBlogPost(root,post,'lake'), /同名文章/);
  assert.deepEqual(await fs.readdir(folder),['lake.md']);
});
