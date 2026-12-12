// After npm run build, start the actual desktop app with an isolated profile.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-lazy-'));
const file = path.join(root, 'plain.md');
const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(root, 'profile') };
delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  await fs.writeFile(file, '# 标题\n\n普通正文。\n');
  app = await electron.launch({ args: [path.resolve(import.meta.dirname, '..'), '--disable-gpu', file], env });
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // file: resources do not consistently appear in PerformanceResourceTiming.
  // CDP reports scripts parsed before and after the debugger attached.
  const cdp = await page.context().newCDPSession(page);
  const scripts = new Set();
  cdp.on('Debugger.scriptParsed', ({ url }) => {
    if (url.startsWith('file:') && url.endsWith('.js')) scripts.add(url.split('/').at(-1));
  });
  await cdp.send('Debugger.enable');
  const requests = async () => [...scripts, ...await page.evaluate(() => Array.from(document.styleSheets,
    sheet => sheet.href?.split('/').at(-1)).filter(Boolean))];
  await page.locator('.md-widget p').filter({ hasText: '普通正文' }).waitFor();
  const initial = await requests();
  assert.ok(initial.some(name => name.startsWith('index-')));
  assert.equal(initial.some(name => /^(katex|asset-references|python|mermaid|elk)-/i.test(name)), false);
  await page.locator('.md-widget p').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('\n\n式子 $x^2$\n\n~~~py\ndef example(): pass\n~~~\n\n尾段');
  await page.locator('.md-widget .katex').first().waitFor();
  await page.locator('.md-widget .hljs-keyword').first().waitFor();
  const later = await requests();
  assert.ok(later.some(name => /^katex-.*\.js$/.test(name)));
  assert.ok(later.some(name => /^katex-.*\.css$/.test(name)));
  assert.ok(later.some(name => /^python-/.test(name)));
  assert.deepEqual(errors, []);
  console.log('PASS 普通文档冷启动、输入公式和 Python 后按需渲染', { initial, loaded: later.filter(name => !initial.includes(name)) });
} finally {
  if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
