// Run independently with Chrome installed. Uses Vite on loopback and a clean
// browser context. No clipboard write, real blog access or external upload.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { cardPageHTML, cardArchive } from '../electron/publish.cjs';
import { unzipSync } from 'fflate';

const vite = await createServer({ server: { host: '127.0.0.1', port: 5279, hmr: false, watch: null } });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1152, height: 816 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.goto(vite.resolvedUrls.local[0]);
  const source = [
    '---', 'title: 山里的一天', 'slug: mountain-1', 'draft: false',
    'publishedAt: 2025-10-27', 'tags: [旅行, 日记]', 'author: 私密备注', '---', '',
    '# 上山', '', '我们走过了 **四座桥**。', '', '## 树林',
    '', '<button id="publish-save" data-command="new" data-dismiss>不执行</button>', '',
    '~~~js', 'const hour = 6', '~~~', '',
    ...Array.from({ length: 36 }, (_, n) => `第 ${n + 1} 段 小径上有松鼠，树下有清泉。` + '\n'),
    '回到山下。'
  ].join('\n');
  await page.locator('.cm-content').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(source);
  const open = async () => {
    await page.locator('[data-command="export"]:visible').first().click();
    await page.locator('#dialog').getByText('排版与发布', { exact: false }).first().click();
    await page.locator('#dialog #publish-save:enabled').waitFor();
  };
  await open();
  const preview = page.locator('#dialog #publish .publish-paper .prose');
  assert.equal(await preview.locator('button,[data-command],[data-dismiss]').count(), 0);
  assert.match(await preview.innerText(), /不执行/);
  assert.equal(await page.locator('#dialog #publish #publish-save').count(), 1);
  const inline = await preview.evaluate(async article => {
    const { wechatHTML } = await import('/src/publish.js');
    return wechatHTML(article, 'paper', 16, 18);
  });
  assert.match(inline, /<strong style="color:/);
  assert.match(inline, /<h2 [^>]*style="[^"]*border-left:/);
  assert.doesNotMatch(inline, /data-command|<style|<button/);
  const mode = page.locator('#dialog #publish-mode');
  await mode.selectOption('paper');
  assert.match(await preview.evaluate(node => getComputedStyle(node).fontFamily), /Georgia/);
  await mode.selectOption('poster');
  await page.locator('#dialog #publish-mark').fill('<水印>');
  assert.equal(await page.locator('#dialog #publish .byline span').innerText(), '<水印>');
  await mode.selectOption('cards');
  const total = Number((await page.locator('#dialog #publish-pager span').innerText()).split('/')[1]);
  assert.ok(total >= 2 && total <= 12);
  const visible = () => page.evaluate(() => {
    const root = document.querySelector('.publish-paper').shadowRoot;
    const frame = root.querySelector('.frame').getBoundingClientRect();
    return Array.from(root.querySelectorAll('.prose > p')).filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.left >= frame.left - 1 && rect.right <= frame.right + 1;
    }).map(node => node.textContent);
  });
  const paragraphs = await visible();
  for (let i = 1; i < total; i++) {
    await page.locator('#dialog #publish-next').click();
    paragraphs.push(...await visible());
  }
  assert.equal(paragraphs.filter(text => /^第 /.test(text)).length, 36);
  assert.equal(paragraphs.at(-1), '回到山下。');
  // Use the same self-contained document and column index as native export.
  const template = await page.locator('.publish-paper').evaluate(async node => {
    const { publicationHTML } = await import('/src/publish.js');
    const root = node.shadowRoot;
    return publicationHTML('登山 & 旅行', root.querySelector('.sheet'), root.querySelector('style'));
  });
  const capture = await browser.newPage({ viewport: { width: 720, height: 800 } });
  const pictures = [];
  for (let i = 0; i < total; i++) {
    await capture.setContent(cardPageHTML(template, i));
    const png = await capture.screenshot({ fullPage: true });
    assert.equal(png.readUInt32BE(16), 720);
    assert.equal(png.readUInt32BE(20), 960);
    assert.notDeepEqual(png, pictures.at(-1));
    pictures.push(png);
  }
  const pages = unzipSync(await cardArchive(pictures));
  assert.equal(Object.keys(pages).length, total);
  assert.deepEqual(Buffer.from(pages['01.png']), pictures[0]);
  await capture.close();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.ok(await page.locator('#dialog #publish').evaluate(node => node.scrollWidth <= node.clientWidth));
  assert.ok(await page.locator('dialog#dialog').evaluate(node => node.scrollWidth <= node.clientWidth), '窄屏弹窗的拖动条应位于弹窗内');
  await mode.selectOption('draft');
  const draft = page.locator('.publish-markdown');
  assert.match(await draft.textContent(), /^---\ndraft: true\ntitle: "山里的一天"/);
  assert.doesNotMatch(await draft.textContent(), /私密备注|draft: false/);
  await page.locator('#dialog #publish-fields [name=description]').fill('山里的一天\ndraft: false');
  assert.match(await draft.textContent(), /山里的一天\\ndraft: false/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#dialog #publish-save').click()]);
  const markdown = await fs.readFile(await download.path(), 'utf8');
  assert.match(markdown, /tags: \["旅行","日记"\]/);
  assert.equal(markdown.split('\n---\n')[1].trim(), source.split('\n---\n')[1].trim());
  await page.setViewportSize({ width: 1152, height: 816 });
  await open();
  await mode.selectOption('tech');
  const [webpage] = await Promise.all([page.waitForEvent('download'), page.locator('#dialog #publish-save').click()]);
  const html = await fs.readFile(await webpage.path(), 'utf8');
  assert.match(html, /上山/);
  assert.doesNotMatch(html, /data-command|data-dismiss|<button|<script/);
  assert.deepEqual(errors, []);
  console.log('PASS 本地草稿、HTML、论文、长图水印、暗色窄屏、正文隔离与卡片翻页', { total });
} finally {
  await browser?.close();
  await vite.close();
}
