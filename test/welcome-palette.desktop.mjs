// Exercise the same native menu, editor and command palette that a writer uses.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

const project = path.resolve(import.meta.dirname, '..');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-welcome-palette-'));

async function withWelcome(profile, check) {
  const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(root, profile) };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [project], env });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(5000);
    await page.locator('[data-command="welcome-new"]').waitFor();
    await check(page, app);
  } finally {
    const stopped = app.waitForEvent('close');
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await stopped;
  }
}

const tabNames = page => page.locator('#document-tabs [role="tab"] > span:first-of-type').allTextContents();
const background = button => button.evaluate(node => getComputedStyle(node).backgroundColor);
const nativeNew = app => app.evaluate(({ BrowserWindow, Menu }) => {
  const item = Menu.getApplicationMenu().items.flatMap(entry => entry.submenu?.items || [])
    .find(entry => entry.label === '新建文档');
  if (item?.accelerator !== 'CmdOrCtrl+N') throw new Error('Missing native New shortcut');
  item.click(undefined, BrowserWindow.getAllWindows()[0]);
});

try {
  await withWelcome('first-write', async page => {
    const first = page.locator('[data-command="welcome-new"]');
    const primary = await background(first);
    assert.notEqual(await background(page.locator('.export-button')), primary, '首次使用时只有写第一篇采用主按钮底色');
    const editor = page.locator('#editor-host');
    const top = (await editor.boundingBox()).y;
    const outline = page.locator('#desk-outline');
    await outline.waitFor();
    await page.locator('.cm-scroller').first().evaluate(el => el.scrollTo(0, el.scrollHeight));
    await outline.locator('button:last-child[aria-current]').waitFor();
    await outline.locator('button').nth(1).click();
    assert.equal(await outline.locator('button').nth(1).getAttribute('aria-current'), 'location');
    const library = page.locator('.topbar [data-command="sidebar"]');
    await library.click();
    await page.locator('#side-content .outline-item').first().waitFor();
    assert.equal(await outline.isVisible(), false, '文稿库打开后只保留一份目录');
    assert.equal((await editor.boundingBox()).y, top, '打开文稿库不应把写作区向下推');
    await library.click();
    await first.click();
    await page.waitForFunction(() => document.querySelector('#location').textContent === '未命名.md');
    assert.deepEqual(await tabNames(page), ['未命名.md']);
    assert.equal(await background(page.locator('.export-button')), primary);

    const typeDraft = async paragraph => {
      await page.keyboard.insertText('# 溪边笔记\n\n' + paragraph);
      await page.waitForFunction(() => document.querySelector('#location').textContent.includes('溪边笔记'));
    };
    await typeDraft('甲的正文');
    await page.locator('.topbar [data-command="new"]').click();
    await typeDraft('乙的正文');
    const labels = await tabNames(page);
    assert.equal(new Set(labels).size, 2, '同名草稿应能辨认');
    const palette = page.locator('.topbar [data-command="quick-open"]');
    await palette.click();
    const input = page.locator('#quick-filter');
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp']) await input.press(key);
    const selected = page.locator('#quick-results [aria-selected="true"]');
    assert.equal(await selected.getAttribute('id'), await input.getAttribute('aria-activedescendant'));
    assert.equal(await selected.getAttribute('data-quick-command'), 'new-window');
    await input.fill('找不到的命令或文件');
    assert.equal(await input.getAttribute('aria-activedescendant'), null);
    await page.locator('#quick-filter').fill('溪边笔记');
    assert.deepEqual(await page.locator('[data-quick-document] strong').allTextContents(), labels);
    await page.locator('#quick-filter').press('Escape');
    assert.equal(await page.locator('#dialog').evaluate(dialog => dialog.open), false, '有查询文本时 Esc 也应一次关闭');
    await page.locator('#dialog').waitFor({ state: 'hidden' });
    await palette.click();
    await page.locator('#quick-filter').fill(labels[0]);
    await page.locator('#quick-filter').press('Enter');
    await page.waitForFunction(() => document.querySelector('#editor-host').innerText.includes('甲的正文'));
    assert.deepEqual(await tabNames(page), labels);
  });

  await withWelcome('pristine-menu', async (page, app) => {
    if (process.platform === 'darwin') {
      await page.locator('#editor-host .cm-content').focus();
      await page.keyboard.press('Meta+t');
      await page.waitForFunction(() => document.querySelector('#location').textContent === '未命名.md');
      assert.deepEqual(await tabNames(page), ['欢迎使用.md', '未命名.md'], '显式新建标签应保留示例');
      await page.locator('#document-tabs [aria-label="关闭 未命名.md"]').click();
      await page.waitForFunction(() => document.querySelector('#location').textContent === '欢迎使用.md');
    }
    await nativeNew(app);
    await page.waitForFunction(() => document.querySelector('#location').textContent === '未命名.md');
    assert.deepEqual(await tabNames(page), ['未命名.md'], '原生新建命令应替换未修改的示例');
  });

  await withWelcome('edited-menu', async (page, app) => {
    await page.locator('.topbar [data-command="source"]').click();
    await page.locator('#editor-host .cm-content').press('End');
    await page.keyboard.insertText('我的示例改动');
    await page.waitForFunction(() => document.querySelector('#save-status').dataset.state === 'dirty');
    await nativeNew(app);
    await page.waitForFunction(() => document.querySelector('#location').textContent === '未命名.md');
    assert.deepEqual(await tabNames(page), ['欢迎使用.md', '未命名.md']);
    await page.locator('#document-tabs [role="tab"]').first().click();
    assert.match(await page.locator('#editor-host').innerText(), /我的示例改动/);
  });
  console.log('PASS 欢迎页布局、目录跟随、新建入口、修改保留、命令面板键盘选中和同名草稿检索');
} finally {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
