// Run explicitly during desktop acceptance. All documents and settings are disposable.
import { _electron as electron } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-safety-ui-'));
const profile = path.join(root, 'profile');
const papers = path.join(root, 'papers');
const file = path.join(papers, '地址与正文.md');
const bomFile = path.join(papers, '首行.md');
const original = '# [目录](note.md)note\r\n\r\n## :smile:note😀\r\n\r\n### [^a][乙](note.md)note\r\n\r\n甲1 甲\r\n\r\n[^a]: 甲\r\n';
const firstLine = '\uFEFF## 岸边\r\n\r\n###### 小标题\r\n\r\n尾段\r\n';
await fs.mkdir(papers);
await fs.mkdir(path.join(profile, 'themes'), { recursive: true });
await fs.writeFile(file, original);
await fs.writeFile(bomFile, firstLine);
await fs.writeFile(path.join(profile, 'themes', 'night.css'), ':root{--color-ink:#eee;--color-paper:#333}');
await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ theme: 'light', autoSave: false }));
const env = { ...process.env, INKSTONE_TEST_USER_DATA: profile };
delete env.ELECTRON_RUN_AS_NODE;
const project = path.resolve(import.meta.dirname, '..');
let app;
try {
  app = await electron.launch({ args: [project, file, '--user-data-dir=' + profile, '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND'], env });
  const page = await app.firstWindow();
  const errors = [];
  const watch = async tab => {
    tab.on('pageerror', e => errors.push(e.message));
    tab.setDefaultTimeout(10000);
    await tab.locator('#write').waitFor();
  };
  await watch(page);
  const top = (cmd, tab = page) => tab.locator(`.topbar [data-command="${cmd}"]`).click();
  const save = async (name, expected) => {
    await page.locator('#save-status[data-state="dirty"]').waitFor();
    await top('save');
    await page.locator('#save-status[data-state="saved"]').waitFor({ state: 'attached' });
    assert.deepEqual(await fs.readFile(name), Buffer.from(expected));
  };

  let edited = original;
  for (const [level, marker] of [[1, ')note'], [2, ':smile:note'], [3, ')note']]) {
    const heading = page.locator('#write h' + level);
    await heading.scrollIntoViewIfNeeded();
    const point = await heading.evaluate(async el => {
      await document.fonts.ready;
      const node = el.lastChild;
      const start = node.nodeValue?.lastIndexOf('note') ?? -1;
      if (start < 0) throw Error('未找到标题中的可见文字');
      const range = document.createRange();
      range.setStart(node, start + 2);
      range.collapse(true);
      const r = range.getBoundingClientRect();
      return [r.left, r.top + r.height / 2];
    });
    await page.mouse.click(...point);
    await page.keyboard.insertText('X');
    edited = edited.replace(marker, marker.replace('note', 'noXte'));
    await save(file, edited);
  }

  await top('find');
  const panel = page.locator('.cm-search');
  await panel.locator('[name=re]').check();
  await panel.locator('[name=search]').fill('甲(\\d+)?');
  await panel.locator('input[name=replace]').fill('乙$1');
  await panel.locator('button[name=replaceAll]').click();
  await panel.locator('[name=search]').press('Escape');
  await save(file, edited.replace('甲1 甲', '乙1 乙'));

  await top('sidebar');
  await page.locator('#side-search').click();
  await page.locator('#folder-search-input').fill('岸边');
  await page.locator('.search-hit').click();
  await page.waitForFunction(() => document.querySelector('#selection-status').textContent === '已选 2 字');
  await page.keyboard.insertText('山间');
  const savedBom = firstLine.replace('岸边', '山间');
  await save(bomFile, savedBom);
  await top('sidebar');

  await top('settings');
  await page.locator('[name=theme]').selectOption('custom:night.css');
  await page.locator('#preferences [type=submit]').click();
  await page.locator('#custom-theme').waitFor({ state: 'attached' });
  const colors = await page.evaluate(() => [
    getComputedStyle(document.querySelector('#write .md-widget p')).color,
    getComputedStyle(document.querySelector('#write .md-widget h6')).color,
    getComputedStyle(document.querySelector('#editor-host .cm-editor')).backgroundColor
  ]);
  assert.deepEqual(colors, ['rgb(238, 238, 238)', 'rgb(238, 238, 238)', 'rgb(51, 51, 51)']);
  await page.locator('#write .md-widget h6').click();
  assert.equal(await page.locator('#write .cm-lv-h6').evaluate(el => getComputedStyle(el).color), colors[0]);

  const opened = app.waitForEvent('window');
  await page.evaluate(() => window.desktop.newWindow());
  const other = await opened;
  await watch(other);
  await top('settings', other);
  await other.locator('[name=autoSave]').check();
  await other.locator('[name=uiMode]').selectOption('workbench');
  await other.locator('[name=theme]').selectOption('light');
  await other.locator('#preferences [type=submit]').click();
  await other.locator('#dialog').waitFor({ state: 'hidden' });
  await other.evaluate(() => window.desktop.zoom(-1));
  for (const tab of [other, page]) {
    await tab.bringToFront();
    await tab.waitForFunction(() => {
      const scale = window.desktop.getZoomFactor();
      const style = getComputedStyle(document.documentElement);
      const mac = document.body.classList.contains('frameless');
      const gap = parseFloat(style.getPropertyValue(mac ? '--traffic-light-space' : '--titlebar-controls-width'));
      return Math.abs(gap * scale - (mac ? 91 : 138)) < .01;
    });
  }
  await other.evaluate(() => window.desktop.zoom(0));
  await page.bringToFront();
  await top('export');
  await page.locator('#pdf-settings summary').click();
  await page.locator('#pdf-preset-name').fill('临时预设');
  await page.locator('[data-pdf-preset-action=save]').click();
  await page.waitForFunction(() => document.querySelector('#pdf-preset-select').textContent.includes('临时预设'));
  await page.keyboard.press('Escape');
  await top('settings');
  assert.equal(await page.locator('[name=autoSave]').isChecked(), false);
  assert.equal(await page.locator('[name=uiMode]').inputValue(), 'typora');
  assert.equal(await page.locator('[name=theme]').inputValue(), 'custom:night.css');
  await page.keyboard.press('Escape');
  await top('source');
  await page.keyboard.insertText('不应自动保存');
  await page.locator('#save-status[data-state=dirty]').waitFor();
  await page.waitForTimeout(1200); // auto-save runs 500 ms after the last edit
  assert.deepEqual(await fs.readFile(bomFile), Buffer.from(savedBom));
  assert.deepEqual(errors, []);
  console.log('PASS 链接命中、正则替换、BOM 搜索、旧主题、多窗口导出和缩放');
} finally {
  if (app) {
    const closed = app.waitForEvent('close');
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await closed;
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
