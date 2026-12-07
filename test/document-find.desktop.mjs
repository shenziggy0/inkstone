import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

const project = path.resolve(import.meta.dirname, '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-document-find-'));
const file = path.join(temp, '山中手记.md');
const initial = '# 山中手记\n\n石阶通向溪边。\n\n返程也走石阶。\n';
await fs.writeFile(file, initial);
const longFile = path.join(temp, '长篇手记.md');
const longSource = ('溪边散步，' + '山路蜿蜒。'.repeat(16) + '石阶。\n').repeat(5000);
await fs.writeFile(longFile, longSource);
const multilineFile = path.join(temp, '跨行正则.md');
await fs.writeFile(multilineFile, 'x\ny\nx\ny');
const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(temp, 'profile') };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: [project, longFile, multilineFile, file], env });
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(5000);
  await page.locator('.topbar [data-command="find"]').click();
  const panel = page.locator('#editor-host .cm-search');
  const search = panel.locator('[name="search"]');
  assert.equal(await search.evaluate(input => document.activeElement === input), true);
  await page.keyboard.insertText('石阶');
  const expectStatus = value => page.waitForFunction(expected =>
    document.querySelector('#editor-host .cm-search [role=status]')?.textContent === expected, value, { timeout: 4000 });
  await expectStatus('共 2 处匹配');
  await search.press('Enter');
  await expectStatus('第 1 / 2 处');
  await search.press('Enter');
  await expectStatus('第 2 / 2 处');
  await search.press('Shift+Enter');
  await expectStatus('第 1 / 2 处');
  await search.fill('不存在');
  await expectStatus('无匹配');
  await search.fill('石.');
  await panel.locator('[name="re"]').check();
  await page.waitForFunction(() => ['共 2 处匹配','第 1 / 2 处'].includes(
    document.querySelector('#editor-host .cm-search [role=status]')?.textContent));
  await search.fill('[');
  await expectStatus('正则表达式无效');
  await panel.locator('[name="re"]').uncheck();
  await search.fill('石阶');
  await panel.locator('input[name="replace"]').fill('小径');
  await panel.locator('button[name="replaceAll"]').click();
  await expectStatus('无匹配');
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(720,480));
  const layout = await panel.evaluate(el => {
    const box = el.getBoundingClientRect();
    const close = el.querySelector('[name=close]').getBoundingClientRect();
    const controls = [...el.querySelectorAll('input:not([type=checkbox]), button, label')];
    return { text: controls.map(e => parseFloat(getComputedStyle(e).fontSize)),
      close: [close.width, close.height], fits: controls.every(e => e.getBoundingClientRect().right <= box.right + 1) };
  });
  assert.ok(layout.text.every(size => size >= 13), JSON.stringify(layout));
  assert.ok(layout.close.every(size => size >= 36), JSON.stringify(layout));
  assert.equal(layout.fits, true, JSON.stringify(layout));
  await search.press('Escape');
  await panel.waitFor({ state:'detached' });
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1240,840));
  await page.locator('.topbar [data-command="save"]').click();
  await page.waitForFunction(() => document.querySelector('#save-status').dataset.state === 'saved');
  assert.equal(await fs.readFile(file,'utf8'), initial.replaceAll('石阶','小径'));
  await page.locator('#document-tabs [role=tab]').filter({ hasText: '长篇手记.md' }).click();
  await page.locator('.topbar [data-command="find"]').click();
  const spawned = page.waitForEvent('worker');
  await search.fill('不存在的词');
  await spawned;
  await search.fill('石阶');
  await expectStatus('共 5000 处匹配');
  await search.press('Shift+Enter');
  await expectStatus('第 5000 / 5000 处');
  await search.press('Escape');
  assert.equal(await fs.readFile(longFile, 'utf8'), longSource);
  await page.locator('#document-tabs [role=tab]').filter({ hasText: '跨行正则.md' }).click();
  await page.locator('.topbar [data-command="find"]').click();
  await panel.locator('[name="re"]').check();
  await search.fill('(?<=x\\n)y');
  await expectStatus('共 2 处匹配');
  await search.press('Enter');
  await expectStatus('第 1 / 2 处');
  await search.press('Enter');
  await expectStatus('第 2 / 2 处');
  console.log('通过：中文查找与替换、最小窗布局、5000 处定位、跨行正则序号。', layout);
} finally {
  // The profile remains in use until the native Electron process has exited.
  const child = app.process();
  if (child.exitCode === null && child.signalCode === null) {
    const closed = once(child, 'close');
    const shutdownTimeout = setTimeout(() => child.kill('SIGKILL'), 15000);
    try {
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
      await closed;
    } finally {
      clearTimeout(shutdownTimeout);
    }
  }
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
