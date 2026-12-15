// Run with a real local Chat Completions model after building the app.
// Optional INKSTONE_ASSISTANT_KEYCHAIN=1 uses a fresh disposable key and the OS key store.
import { _electron as electron, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assistant from '../electron/assistant.cjs';

const endpoint = assistant.endpointFor(process.env.INKSTONE_ASSISTANT_URL || 'http://127.0.0.1:18561/v1', 'local');
const model = process.env.INKSTONE_ASSISTANT_MODEL || 'qwen2.5-0.5b-instruct';
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-assistant-desktop-'));
const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(root, 'profile') };
delete env.ELECTRON_RUN_AS_NODE;
const project = path.resolve(import.meta.dirname, '..');
const file = path.join(root, '航海日记.md');
const prefix = '这一行不会发送。\n\n';
const text = 'The sky is blue.';
const errors = [];
let app;
try {
  await fs.writeFile(file, prefix + text);
  app = await electron.launch({ args: [project, file, '--no-sandbox', '--disable-gpu'], env });
  const command = name => app.evaluate(({ BrowserWindow }, value) => {
    BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', value);
  }, name);
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  const editor = page.locator('#editor-host .cm-content');
  await expect(editor).toContainText(text, { timeout: 15000 });
  const panel = page.locator('dialog#dialog #assistant');
  const settings = () => page.evaluate(async () => (await window.desktop.assistantSettings()).value);
  assert.equal((await settings()).enabled, false);
  await command('assistant-settings');
  await panel.locator('[name=enabled]').check();
  await panel.locator('[name=mode]').selectOption('local');
  await panel.locator('[name=endpoint]').fill(endpoint);
  await panel.locator('[name=model]').fill(model);
  await panel.locator('#assistant-save').click();
  await panel.waitFor({ state: 'hidden' });
  const profile = await settings();
  assert.equal(profile.enabled, true);
  assert.equal(profile.endpoint, endpoint);
  assert.equal(profile.hasToken, false);
  const [aborted, duplicate, cancelled] = await page.evaluate(async ({ text, revision }) => {
    const { value: doc } = await window.desktop.newDocument(text, '请求控制.md');
    const request = { requestId: crypto.randomUUID(), id: doc.id, from: 0, to: text.length, text, task: 'translate', prompt: '简体中文', revision };
    const result = await Promise.all([
      window.desktop.requestAssistant(request), window.desktop.requestAssistant(request),
      window.desktop.cancelAssistant(request.requestId)
    ]);
    await window.desktop.closeDocument(doc.id);
    return result;
  }, { text, revision: profile.revision });
  assert.match(aborted.error, /取消/);
  assert.match(duplicate.error, /尚未结束/);
  assert.equal(cancelled.value, true);
  console.log('PASS 默认关闭、回环配置、并发拦截和取消');

  await command('source');
  await editor.locator('.cm-line').filter({ hasText: text }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await page.locator('#selection-tools [data-command="assistant"]').click();
  await expect(panel.locator('.assistant-text')).toHaveText(text);
  await panel.locator('[name=task]').selectOption('translate');
  await panel.locator('[name=prompt]').fill('简体中文');
  await panel.locator('#assistant-send').click();
  await panel.locator('.assistant-change, .assistant-error, #assistant-send:visible').first().waitFor({ timeout: 125000 });
  const row = panel.locator('.assistant-change').first();
  assert.ok(await row.isVisible(), await panel.locator('[role=status]').textContent());
  assert.equal(await row.locator('.assistant-text').first().textContent(), text);
  const answer = await row.locator('.assistant-text').last().textContent();
  assert.match(answer, /[\p{Script=Han}]/u);
  await row.locator('[data-reject]').click();
  assert.ok(await panel.locator('#assistant-apply').isDisabled());
  assert.equal(await fs.readFile(file, 'utf8'), prefix + text);
  await row.locator('[data-accept]').click();
  await panel.locator('#assistant-apply').click();
  await panel.waitFor({ state: 'hidden' });
  await command('save');
  await expect.poll(() => fs.readFile(file, 'utf8')).toBe(prefix + answer);
  await editor.focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await command('save');
  await expect.poll(() => fs.readFile(file, 'utf8')).toBe(prefix + text);
  console.log('PASS 本地模型翻译、预览、拒绝、接受、保存及一次撤销');

  if (env.INKSTONE_ASSISTANT_KEYCHAIN === '1') {
    const token = randomUUID();
    const result = await page.evaluate(input => window.desktop.saveAssistantSettings(input), { ...profile, token });
    assert.ok(result.ok, result.error);
    const stored = await fs.readFile(path.join(env.INKSTONE_TEST_USER_DATA, 'assistant.json'), 'utf8');
    assert.ok(!stored.includes(token));
    assert.ok(JSON.parse(stored).encryptedToken);
    assert.ok(!JSON.stringify(result).includes(token));
    const keyed = await settings();
    assert.ok(keyed.hasToken && !('token' in keyed) && !('encryptedToken' in keyed));
    const moved = await page.evaluate(input => window.desktop.saveAssistantSettings(input), { ...keyed, endpoint: endpoint + '/other' });
    assert.ok(moved.ok && !moved.value.hasToken);
    console.log('PASS 系统密钥库加密、设置不回显及变更地址清除密钥');
  }
  assert.deepEqual(errors, []);
} finally {
  const stopped = app?.waitForEvent('close').catch(() => {});
  await app?.evaluate(({ app }) => app.exit(0)).catch(() => {});
  await stopped;
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
