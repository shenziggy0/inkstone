// End-to-end desktop workflows using actual Markdown, application data and a native editor.
import { _electron as electron, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-desk-'));
const project = path.resolve(import.meta.dirname, '..');
const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(root, 'profile') };
delete env.ELECTRON_RUN_AS_NODE;
const src = path.join(root, '山中.md'), dest = path.join(root, '河流.md');
const photo = path.join(root, '湖.png');
await fs.copyFile(path.join(project, 'docs/assets/logo-256.png'), photo);
await fs.writeFile(src, '# 山中\n\n## 树林\n\n沿着山路往前走。\n\n## 湖岸\n\n![湖](湖.png)\n\n' +
  Array.from({length:65}, (_,i) => '我在湖边写下的第 '+i+' 段。').join('\n\n') + '\n\n');
await fs.writeFile(dest, '# 河流\n\n## 倒影\n\n[山中](山中.md)\n\n#游记\n');
let app, page;
const errors = [];
async function launch(...files) {
  const executablePath = env.INKSTONE_BINARY;
  app = await electron.launch({ executablePath, args:executablePath ? files : [project, ...files], env });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.locator('#editor-host .cm-content').first().waitFor();
}
const command = name => app.evaluate(({BrowserWindow}, value) =>
  BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command',value), name);
const shot = async name => {
  if (!env.INKSTONE_SHOT_DIR) return;
  await page.waitForTimeout(420);
  await page.screenshot({ path:path.join(env.INKSTONE_SHOT_DIR, name+'.png'), scale:'css' });
};
const dialog = () => page.locator('#app > dialog');
const escape = async () => { await page.keyboard.press('Escape'); await dialog().waitFor({state:'hidden'}); };
const bottom = () => page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
try {
  await launch(dest,src);
  await expect(page.locator('#location')).toHaveText('山中.md');
  await page.locator('.topbar [data-command="favorite"]').click();
  await expect(page.locator('.topbar [data-command="favorite"]')).toHaveAttribute('aria-pressed','true');
  await command('pin');
  await expect(page.locator('.document-tab').first()).toContainText('山中');
  await command('inspect');
  await page.locator('#inspector [data-fold="3"]').click();
  await page.locator('.section-summary').waitFor();
  await shot('inspector');
  await page.locator('.section-summary').click();
  await expect(page.locator('#editor-host')).toContainText('沿着山路');
  await command('heading-search');
  await page.locator('#inspector input').fill('倒影');
  await page.locator('.heading-results button').first().click();
  await expect(page.locator('#location')).toHaveText('河流.md');
  await expect(page.locator('#position')).toContainText('行 3，');
  await command('inspect');
  await page.locator('#document-tabs [role=tab]').first().click();
  await command('resources');
  await page.locator('#resources [data-preview]').first().waitFor();
  await shot('resources');
  await page.locator('#resources [data-section-key="backlinks"]').click();
  await expect(page.locator('.resource-body')).toContainText('河流.md');
  await escape();
  await command('publish');
  await dialog().locator('#publish').waitFor();
  await shot('publish');
  await escape();
  console.log('PASS 收藏、固定、折叠、跨文稿标题、资源与反向链接、排版预览');

  await page.locator('#editor-host .cm-content').focus();
  await bottom();
  await page.keyboard.insertText('/todo');
  await page.locator('.cm-tooltip-autocomplete').waitFor();
  await shot('slash');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('记下路线\n\n[[河流#倒');
  await page.locator('.cm-tooltip-autocomplete').filter({hasText:'倒影'}).waitFor();
  await page.keyboard.press('Enter');
  await command('save');
  await expect(page.locator('#save-status')).toHaveAttribute('data-state','saved');
  const saved = await fs.readFile(src,'utf8');
  assert.match(saved, /- \[ \] 记下路线/);
  assert.match(decodeURIComponent(saved), /\[倒影\]\(河流.md#倒影\)/);
  const position = await page.locator('#position').textContent();
  await command('writing-stats');
  await shot('stats');
  await page.locator('input[name=goal]').fill('1200');
  await page.locator('#writing-progress button').click();
  await dialog().waitFor({state:'hidden'});
  assert.equal(await page.evaluate(async () => (await window.desktop.settings()).value.dailyGoal),1200);
  console.log('PASS 斜杠、双括号补全、保存、统计目标');

  await command('new');
  await expect(page.locator('#location')).toHaveText('未命名.md');
  await page.keyboard.insertText('# 旅行备忘\n\n记得带相机。');
  await command('park-draft');
  await expect(page.locator('#notification')).toContainText('已放入草稿箱');
  await command('new');
  await expect(page.locator('#location')).toHaveText('未命名.md');
  await page.keyboard.insertText('# 退出后保留\n\n明天去码头。');
  await page.waitForFunction(()=>document.querySelector('#location').textContent.includes('退出后保留'));
  await app.close();
  await launch();
  await command('desk');
  await page.locator('#desk-draft').click();
  await expect(page.locator('#desk-list .desk-row')).toHaveCount(2);
  await shot('drafts');
  await page.locator('#desk-list .desk-row').filter({hasText:'旅行备忘'}).click();
  await expect(page.locator('#editor-host')).toContainText('记得带相机。');
  await command('desk');
  await shot('desk');
  await page.locator('#desk-favorite').click();
  await page.locator('#desk-list .desk-row').filter({hasText:'山中'}).click();
  await expect(page.locator('#position')).toHaveText(position);
  await page.waitForFunction(()=>document.querySelector('#editor-host .cm-scroller').scrollTop>50);
  await expect(page.locator('.document-tab').first()).toContainText('山中');
  assert.deepEqual(errors,[]);
  console.log('PASS 退出保留及手动存放草稿、重启、固定、收藏、光标和滚动位置');
} finally {
  if (errors.length) console.error(errors);
  if (app) {
    const stopped = app.waitForEvent('close').catch(()=>{});
    await shot('last').catch(()=>{});
    await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
    await stopped;
  }
  await fs.rm(root,{recursive:true,force:true,maxRetries:4});
}
