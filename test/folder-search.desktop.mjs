import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

const project = path.resolve(import.meta.dirname, '..');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-search-ui-'));
const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(root, 'profile') };
delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  const notes = path.join(root, '文稿');
  await fs.mkdir(notes);
  const files = [];
  for (const [name, content] of [
    ['山路', '石阶边有树。\n石阶有些湿。'],
    ['水潭', '石阶旁还有石阶。'],
    ['拍摄', '[待办] 拍一张石阶的照片。'],
    ['行李', '收好笔记本。']
  ]) {
    const file = path.join(notes, name + '.md');
    await fs.writeFile(file, content);
    files.push(file);
  }
  app = await electron.launch({ args: [project, ...files], env });
  const page = await app.firstWindow();
  await page.waitForFunction(() => document.querySelectorAll('#document-tabs [role="tab"]').length === 4);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(720, 480));
  await page.waitForFunction(() => innerWidth === 720 && innerHeight === 480);
  await page.locator('.topbar [data-command="sidebar"]').click();
  await page.locator('#side-search').click();
  const input = page.locator('#folder-search-input');
  const summary = page.locator('#folder-search-summary');
  await input.fill('石阶');
  await page.waitForFunction(() => document.querySelectorAll('.search-hit').length === 4);
  assert.equal(await summary.innerText(), '3 个文件，显示 4 行匹配');
  assert.equal(await page.locator('.search-hit mark').count(), 5);
  const visible = await page.locator('#side-content').evaluate(panel => {
    const { top, bottom } = panel.getBoundingClientRect();
    return ['#folder-search-summary', '.search-hit'].every(selector => {
      const row = panel.querySelector(selector).getBoundingClientRect();
      return row.top >= top && row.bottom <= bottom + 1;
    });
  });
  assert.ok(visible, '最小窗口应直接看到摘要和第一行命中，无需先滚动');
  console.log('PASS 720×480 搜索结果首屏完整可见，5 处命中按 4 行报告');

  const regex = page.locator('[data-search-option="regex"]');
  await regex.check();
  await input.fill('石[阶]');
  await page.waitForFunction(() => document.querySelectorAll('.search-hit mark').length === 5);
  assert.equal(await summary.innerText(), '3 个文件，显示 4 行匹配');
  await input.fill('[');
  await page.getByRole('button', { name: '按普通文本搜索' }).waitFor();
  assert.match(await summary.innerText(), /正则表达式无效.*右方括号/);
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('.search-hit').count(), 0);
  await page.getByRole('button', { name: '按普通文本搜索' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.search-hit').length === 1);
  assert.equal(await regex.isChecked(), false);
  assert.equal(await input.inputValue(), '[');
  assert.equal(await input.getAttribute('aria-invalid'), 'false');
  assert.equal(await page.locator('.search-hit mark').innerText(), '[');
  console.log('PASS 无效正则显示具体原因；保留输入切换为普通文本后找回原文');
} finally {
  if (app) {
    const closed = app.waitForEvent('close');
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await closed;
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
}
