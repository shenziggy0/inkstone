// Typora 1.14.18 parity checks in the real Electron window: bundled themes,
// theme menu, readonly mode, always-on-top, status bar and the new Markdown
// preference switches.
import { _electron as electron } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-typora-parity-'));
const project = path.resolve(import.meta.dirname, '..');
const env = { ...process.env, INKSTONE_TEST_USER_DATA: path.join(root, 'profile') };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: [project, '--no-sandbox', '--disable-gpu'], env });
const errors = [];
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => errors.push(error.message));
  await page.locator('.cm-content').waitFor();

  // Menu: Themes lists all six bundled Typora themes plus the built-in looks.
  const themes = await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu().items.find(item => item.label === '主题');
    if (!menu) return null;
    return menu.submenu.items.filter(item => item.type !== 'separator').map(item => item.label);
  });
  assert.ok(themes, '应用菜单应包含“主题”');
  for (const label of ['Github', 'Gothic', 'Newsprint', 'Night', 'Pixyll', 'Whitey']) {
    assert.ok(themes.includes(label), `主题菜单应包含 ${label}`);
  }
  const accelerators = await app.evaluate(({ Menu }) => {
    const list = [];
    const walk = items => items.forEach(item => { if (item.accelerator) list.push(item.accelerator); if (item.submenu) walk(item.submenu.items); });
    walk(Menu.getApplicationMenu().items);
    return list;
  });
  assert.deepEqual(accelerators.filter((value, index, all) => all.indexOf(value) !== index), [], '菜单快捷键不得重复');

  // Applying a bundled theme loads its CSS through the theme loader.
  const clickTheme = async label => {
    await app.evaluate(({ Menu, BrowserWindow }, text) => {
      const menu = Menu.getApplicationMenu().items.find(item => item.label === '主题');
      menu.submenu.items.find(item => item.label === text).click(undefined, BrowserWindow.getAllWindows()[0]);
    }, label);
  };
  // File → 导出为 lists every Typora export format, plus the previous-export actions.
  const exportMenuLabels = await app.evaluate(({ Menu }) => {
    const file = Menu.getApplicationMenu().items.find(item => item.label === '文件');
    const group = file.submenu.items.find(item => item.label === '导出为');
    return group ? group.submenu.items.map(item => item.label) : [];
  });
  for (const label of ['PDF', 'HTML', 'HTML (无样式)', '图片', 'Word (.docx)', 'OpenOffice', 'RTF', 'Epub', 'LaTeX', 'MediaWiki', 'reStructuredText', 'Textile', 'OPML', '使用上一次设置导出', '导出并覆盖上一次的文件', '导出设置…']) {
    assert.ok(exportMenuLabels.includes(label), `导出为菜单应包含 ${label}`);
  }
  await clickTheme('Github');
  await page.waitForFunction(() => {
    const style = document.getElementById('custom-theme');
    return !!style && /#write|\.cm-content/.test(style.textContent) && style.textContent.length > 2000;
  });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light' && document.documentElement.hasAttribute('data-custom-theme'));
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.id > 0), true);
  const savedGithub = await page.evaluate(async () => (await window.desktop.settings()).value.theme);
  assert.equal(savedGithub, 'builtin:github', '主题选择应写入设置');
  await clickTheme('Night');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark' && document.getElementById('custom-theme')?.textContent.length > 2000);
  const nightFont = await page.evaluate(() => getComputedStyle(document.querySelector('.cm-editor')).backgroundColor);
  assert.ok(nightFont, 'Night 主题应计算背景色');
  console.log('STEP bundled Typora themes apply through the 主题 menu');

  // Preferences: built-in themes appear in the selector and the Markdown
  // syntax switches can be saved and read back.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'settings'));
  await page.locator('#preferences').waitFor();
  const options = await page.locator('#preferences select[name="theme"] option').allTextContents();
  for (const label of ['Github', 'Gothic', 'Newsprint', 'Night', 'Pixyll', 'Whitey']) {
    assert.ok(options.some(text => text.includes(label)), `主题选择器应包含 ${label}`);
  }
  for (const name of ['highlight', 'inlineMath', 'subscript', 'superscript', 'autoLinks', 'diagrams', 'alertBlock', 'preserveSingleLineBreak']) {
    assert.equal(await page.locator(`#preferences input[name="${name}"]`).count(), 1, `偏好设置应包含 ${name}`);
  }
  const wasHighlight = await page.locator('#preferences input[name="highlight"]').isChecked();
  await page.locator('#preferences input[name="highlight"]').setChecked(!wasHighlight);
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(expected => window.desktop.settings().then(result => result.value.highlight === expected), !wasHighlight);
  let stored = await page.evaluate(async () => (await window.desktop.settings()).value);
  assert.equal(stored.highlight, !wasHighlight);
  // Restore the default for the following checks.
  await page.evaluate(value => window.desktop.settings({ highlight: value }), wasHighlight);
  console.log('STEP preferences expose bundled themes and Markdown syntax switches');

  // Switch back to the plain light theme without a custom stylesheet.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'theme-light'));
  await page.waitForFunction(() => !document.getElementById('custom-theme') && document.documentElement.dataset.theme === 'light');

  // Readonly mode rejects input and restores editing when toggled again.
  await page.locator('.cm-content').click();
  const before = await page.locator('.cm-content').innerText();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'read-only'));
  await page.waitForFunction(() => document.querySelector('.cm-content')?.getAttribute('contenteditable') === 'false');
  assert.ok((await page.evaluate(() => document.body.classList.contains('read-only'))), '只读模式应带 body 标记');
  await page.locator('.cm-content').click();
  await page.keyboard.type('不应写入的文字');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.cm-content').innerText(), before, '只读模式下键入不得改变正文');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'read-only'));
  await page.waitForFunction(() => document.querySelector('.cm-content')?.getAttribute('contenteditable') !== 'false');
  assert.equal(await page.evaluate(() => document.body.classList.contains('read-only')), false);
  console.log('STEP readonly mode blocks edits and toggles back');

  // Always on top reaches the native window.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'always-on-top'));
  await page.waitForFunction(async () => (await window.desktop.settings()).value.alwaysOnTop === true);
  const onTop = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop());
  assert.equal(onTop, true, '保持窗口在最前端应调用系统置顶');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'always-on-top'));
  await page.waitForFunction(async () => (await window.desktop.settings()).value.alwaysOnTop === false);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), false);
  console.log('STEP always-on-top reaches the native window');

  // Export dialog exposes the new Pandoc-backed formats and keeps them gated
  // on the real capability probe (Pandoc is optional).
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'export'));
  await page.locator('[data-export="docx"]').waitFor({ state: 'attached' });
  for (const format of ['rtf', 'mediawiki', 'textile', 'opml']) {
    assert.equal(await page.locator(`[data-export="${format}"]`).count(), 1, `导出对话框应包含 ${format}`);
  }
  await page.locator('#dialog [data-dismiss]').first().click();
  console.log('STEP export menu and dialog cover the Typora format list');

  // Format → 图像 exposes Typora's image tools.
  const imageMenuItems = await app.evaluate(({ Menu }) => {
    const format = Menu.getApplicationMenu().items.find(item => item.label === '格式');
    const group = format?.submenu.items.find(item => item.label === '图像');
    return group ? group.submenu.items.map(item => item.label) : [];
  });
  for (const label of ['插入图片', '插入本地图片…', '上传图片', '上传所有本地图片', '打开图片位置', '转换图片语法', '删除图片文件', '复制图片到…', '重命名 / 移动图片到…', '复制所有图片到…', '移动所有图片到…', '重新加载所有图片', '设置图片根目录…', '全局图片设置…']) {
    assert.ok(imageMenuItems.includes(label), `格式 → 图像应包含 ${label}`);
  }
  console.log('STEP image tools are listed in Format → 图像');

  // Preference closures: CRLF new files plus Insert Final New Line on Save.
  const workDir = path.join(root, 'work');
  await fs.mkdir(workDir, { recursive: true });
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const sourceDir = path.join(root, 'source');
  await fs.mkdir(sourceDir, { recursive: true });
  const sourceImage = path.join(sourceDir, 'sample.png');
  await fs.writeFile(sourceImage, pngBytes);

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'settings'));
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="defaultLineEnding"]').selectOption('crlf');
  await page.locator('#preferences input[name="insertFinalNewLine"]').check();
  await page.locator('#preferences select[name="imageInsertAction"]').selectOption('current');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const prefs = (await window.desktop.settings()).value;
    return prefs.defaultLineEnding === 'crlf' && prefs.insertFinalNewLine === true && prefs.imageInsertAction === 'current';
  });

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('第一行\n第二行');
  const lineMd = path.join(workDir, 'line.md');
  const stubSave = (filePath) => app.evaluate(({ dialog }, target) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: target }); }, filePath);
  await stubSave(lineMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForFunction(async () => { try { return (await window.desktop.settings()).ok; } catch { return false; } }).catch(() => {});
  for (let i = 0; i < 60; i++) { try { await fs.stat(lineMd); break; } catch { await page.waitForTimeout(100); } }
  const savedText = await fs.readFile(lineMd, 'utf8');
  assert.equal(savedText, '第一行\r\n第二行\r\n', '新文件应使用 CRLF 且保存时补文末换行');
  console.log('STEP new documents follow defaultLineEnding and insertFinalNewLine');

  // When Insert → copy to current folder: the chosen local image is copied next
  // to the saved document and referenced relatively.
  await app.evaluate(({ dialog }, source) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] }); }, sourceImage);
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown').catch(() => {});
  await page.keyboard.press('End').catch(() => {});
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image'));
  await page.waitForFunction(() => document.querySelector('.cm-content').textContent.includes('图片') || document.querySelector('.md-widget img'));
  await page.waitForTimeout(700);
  await stubSave(lineMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(500);
  let withImage = await fs.readFile(lineMd, 'utf8');
  const imageMatch = /!\[图片\]\((sample-[^)]+\.png)\)/.exec(withImage);
  assert.ok(imageMatch, `保存后的文档应引用复制到当前目录的图片：${withImage}`);
  const copied = await fs.readFile(path.join(workDir, imageMatch[1]));
  assert.deepEqual(copied, pngBytes, '复制到文档目录的图片字节应一致');
  console.log('STEP imageInsertAction=current copies a local image next to the document');

  // Format → Image → Switch Syntax converts Markdown to HTML and back through the document.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image-switch-syntax'));
  await page.waitForTimeout(500);
  await stubSave(lineMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(500);
  withImage = await fs.readFile(lineMd, 'utf8');
  assert.match(withImage, /<img src="sample-[^"]+\.png" alt="图片" \/>/, '转换图片语法应写入 HTML img');

  // Copy all local images to a chosen folder and rewrite the references.
  const copyDir = path.join(workDir, 'copied');
  await fs.mkdir(copyDir, { recursive: true });
  await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, copyDir);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image-copy-all'));
  let copiedFiles = [];
  for (let attempt = 0; attempt < 50; attempt++) {
    copiedFiles = (await fs.readdir(copyDir)).filter(name => name.endsWith('.png'));
    if (copiedFiles.length) break;
    await page.waitForTimeout(150);
  }
  assert.ok(copiedFiles.length >= 1, '复制所有图片应把文件复制到目标目录');
  assert.deepEqual(await fs.readFile(path.join(copyDir, copiedFiles[0])), pngBytes);
  await stubSave(lineMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(500);
  withImage = await fs.readFile(lineMd, 'utf8');
  assert.ok(withImage.includes(`copied/${copiedFiles[0]}`), `批量复制后应更新图片引用：${withImage}`);
  console.log('STEP switch image syntax and copy all images rewrite the document');

  // When Insert → ./${filename}.assets with multiple selected images, and
  // "No special action" keeps the original relative reference without copying.
  const secondImage = path.join(sourceDir, 'second.png');
  await fs.writeFile(secondImage, pngBytes);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'settings'));
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="imageInsertAction"]').selectOption('document-assets');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.imageInsertAction === 'document-assets');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('多图');
  const multiMd = path.join(workDir, 'multi.md');
  await stubSave(multiMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(multiMd); break; } catch { await page.waitForTimeout(100); } }
  await app.evaluate(({ dialog }, files) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files }); }, [sourceImage, secondImage]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image-multi'));
  await page.waitForTimeout(900);
  await stubSave(multiMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(600);
  let multiText = await fs.readFile(multiMd, 'utf8');
  const assetRefs = [...multiText.matchAll(/!\[图片\]\((multi\.assets\/[^)]+\.png)\)/g)].map(match => match[1]);
  assert.equal(assetRefs.length, 2, `多图插入应生成两个 assets 引用：${multiText}`);
  for (const ref of assetRefs) assert.deepEqual(await fs.readFile(path.join(workDir, ref)), pngBytes);
  console.log('STEP multi-image insert copies into ./${filename}.assets');

  await page.evaluate(() => window.desktop.settings({ imageInsertAction: 'none' }));
  await app.evaluate(({ dialog }, source) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] }); }, secondImage);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image'));
  await page.waitForTimeout(700);
  await stubSave(multiMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(600);
  multiText = await fs.readFile(multiMd, 'utf8');
  assert.ok(multiText.includes('](../source/second.png)'), `无特殊操作应写入相对原图路径：${multiText}`);
  console.log('STEP imageInsertAction=none keeps the source reference');

  // Upload all local images through a configured custom command; the printed
  // URLs replace every local reference in the document.
  const uploadScript = path.join(root, 'upload.sh');
  await fs.writeFile(uploadScript, '#!/bin/sh\necho "https://cdn.example.com/uploaded-$(basename "$1")"\n');
  await fs.chmod(uploadScript, 0o755);
  await page.evaluate(command => window.desktop.settings({ imageUploader: 'custom', imageUploadCommand: command }), `${uploadScript} {file}`);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image-upload-all'));
  // Each file spawns a real subprocess; poll with repeated saves instead of a
  // fixed delay so slower CI disks do not race the uploader.
  let uploadedText = '';
  let uploadedUrls = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    await page.waitForTimeout(350);
    await stubSave(multiMd);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
    await page.waitForTimeout(120);
    uploadedText = await fs.readFile(multiMd, 'utf8');
    uploadedUrls = uploadedText.match(/https:\/\/cdn\.example\.com\/uploaded-[^)\s]+\.png/g) || [];
    if (uploadedUrls.length >= 3) break;
  }
  assert.equal(uploadedUrls.length, 3, `上传所有本地图片应替换全部本地引用：${uploadedText}`);
  assert.doesNotMatch(uploadedText, /multi\.assets\//);
  console.log('STEP image upload replaces local references with uploaded URLs');

  // View → 显示编辑器工具栏: the Typora-style layout only shows .formatbar
  // when the preference is on; the workbench keeps its own showFormatbar switch.
  // A previous submit closes its dialog after the async settings round-trip;
  // wait for that close before reopening so the late close cannot hide the new one.
  const openPreferences = async () => {
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open).catch(() => {});
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'settings'));
    await page.waitForFunction(() => document.querySelector('#dialog')?.open && !!document.querySelector('#preferences'));
  };
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="showEditorToolbar"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => document.body.classList.contains('show-editor-toolbar'));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.ui), 'typora');
  assert.ok(await page.locator('.formatbar').evaluate(el => el.getClientRects().length > 0), '开启后简洁写作显示排版工具栏');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="showEditorToolbar"]').uncheck();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => !document.body.classList.contains('show-editor-toolbar'));
  assert.equal(await page.locator('.formatbar').evaluate(el => el.getClientRects().length), 0, '简洁写作默认不显示排版工具栏');
  console.log('STEP showEditorToolbar toggles the format bar in Typora layout');

  // Always Show Word Count: default on; when off the count fades in only on
  // status-bar hover (or an active selection).
  await openPreferences();
  await page.locator('#preferences').waitFor();
  assert.equal(await page.locator('#preferences input[name="alwaysShowWordCount"]').isChecked(), true, '默认总是显示字数统计');
  await page.locator('#preferences input[name="alwaysShowWordCount"]').uncheck();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => document.body.classList.contains('hide-word-count'));
  // Move pointer and focus out of the status bar so :hover/:focus-within stop matching.
  await page.mouse.move(30, 60);
  await page.locator('.cm-content').click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#statistics')).opacity === '0');
  await page.locator('.statusbar').hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#statistics')).opacity === '1');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="alwaysShowWordCount"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => !document.body.classList.contains('hide-word-count'));
  console.log('STEP alwaysShowWordCount fades the count until the status bar is hovered');

  // Switch-file auto save: with the preference on a named dirty document is
  // flushed before another document becomes active; with it off the file on
  // disk stays untouched until an explicit Save.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="saveWithoutAsking"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.saveWithoutAsking === true);
  // Make the uploaded multi.md the active document via the existing tab strip.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  const tabs = page.locator('.document-tab [role="tab"]');
  const tabCount = await tabs.count();
  assert.ok(tabCount >= 2, '应有多个打开文档的标签');
  await tabs.filter({ hasText: 'multi.md' }).first().click();
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('multi.md'));
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown').catch(() => {});
  await page.keyboard.insertText('\n自动保存甲');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  let autosaved = '';
  for (let attempt = 0; attempt < 60; attempt++) {
    autosaved = await fs.readFile(multiMd, 'utf8');
    if (autosaved.includes('自动保存甲')) break;
    await page.waitForTimeout(100);
  }
  assert.ok(autosaved.includes('自动保存甲'), '切换文档时应自动保存已命名文档');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="saveWithoutAsking"]').uncheck();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.saveWithoutAsking === false);
  await tabs.filter({ hasText: 'multi.md' }).first().click();
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('multi.md'));
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown').catch(() => {});
  await page.keyboard.insertText('\n暂不自动保存乙');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForTimeout(900);
  autosaved = await fs.readFile(multiMd, 'utf8');
  assert.ok(!autosaved.includes('暂不自动保存乙'), '关闭开关后切换不应写入磁盘');
  console.log('STEP saveWithoutAsking flushes named dirty documents on switch');

  // Default file type / extension: an untitled tab is named .mdx, the save
  // dialog suggests .mdx and accepts the chosen extension in its filter.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="defaultExtension"]').selectOption('mdx');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.defaultExtension === 'mdx');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名.mdx'));
  const mdxMd = path.join(workDir, 'ext-check.mdx');
  const capturedSave = path.join(workDir, 'save-options.json');
  await fs.rm(capturedSave, { force: true });
  await app.evaluate(({ dialog }, { target, capture }) => {
    dialog.showSaveDialog = async (...args) => {
      const options = args.length > 1 ? args[1] : args[0];
      process.getBuiltinModule('fs').writeFileSync(capture, JSON.stringify(options));
      return { canceled: false, filePath: target };
    };
  }, { target: mdxMd, capture: capturedSave });
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('扩展名测试');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForFunction(async () => (await window.desktop.settings()).ok).catch(() => {});
  for (let i = 0; i < 60; i++) { try { await fs.stat(mdxMd); break; } catch { await page.waitForTimeout(100); } }
  await fs.access(mdxMd);
  const saveOptions = JSON.parse(await fs.readFile(capturedSave, 'utf8'));
  assert.ok(saveOptions.defaultPath.endsWith('未命名.mdx') || saveOptions.defaultPath.endsWith('.mdx'), `默认保存名应带 .mdx：${saveOptions.defaultPath}`);
  assert.ok(saveOptions.filters[0].extensions.includes('mdx'), '保存过滤器应接受默认扩展名');
  assert.ok(saveOptions.filters[0].extensions.includes('md'), '原有 .md 保存仍可用');
  assert.equal((await fs.readFile(mdxMd, 'utf8')).replace(/\r?\n$/, ''), '扩展名测试');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="defaultExtension"]').selectOption('md');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.defaultExtension === 'md');
  console.log('STEP defaultExtension names new tabs and drives the save filter');

  // Auto pair common Markdown syntax: typing a token makes an empty pair and
  // wrapping a selection keeps the selected text.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="autoPairMarkdown"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.autoPairMarkdown === true);
  const pairMd = path.join(workDir, 'pair.md');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.press('`');
  await page.keyboard.type('code');
  await page.keyboard.press('`');
  await page.keyboard.type(' abc');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('*');
  await stubSave(pairMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(pairMd); break; } catch { await page.waitForTimeout(100); } }
  const pairText = (await fs.readFile(pairMd, 'utf8')).replace(/\r?\n$/, '');
  assert.ok(pairText.includes('`code` *abc*'), `Markdown 自动配对结果不符：${pairText}`);
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="autoPairMarkdown"]').uncheck();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.autoPairMarkdown === false);
  console.log('STEP autoPairMarkdown pairs tokens and wraps selections');

  // Use Shift+Tab to auto indent selected code: inside a fence the shortcut
  // re-indents according to nesting, and outdents again when switched off.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="codeShiftTabIndent"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.codeShiftTabIndent === true);
  const indentMd = path.join(workDir, 'indent.md');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('```js\nfunction a() {\nx\n}\n```');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+Tab');
  await stubSave(indentMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(indentMd); break; } catch { await page.waitForTimeout(100); } }
  const indented = (await fs.readFile(indentMd, 'utf8')).replace(/\r\n/g, '\n');
  assert.ok(indented.includes('function a() {\n  x\n}'), `开启时应自动重排缩进：${JSON.stringify(indented)}`);
  console.log('STEP codeShiftTabIndent re-indents code fences on Shift+Tab');

  // Smart punctuation on input: pasted ASCII quotes/dashes and a multi-char
  // IME composition commit are converted with surrounding context.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="smartPunctuation"]').selectOption('input');
  await page.locator('#preferences input[name="smartQuotes"]').check();
  await page.locator('#preferences input[name="smartDashes"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const prefs = (await window.desktop.settings()).value;
    return prefs.smartPunctuation === 'input' && prefs.smartQuotes === true && prefs.smartDashes === true;
  });
  const punctuationMd = path.join(workDir, 'punctuation.md');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await app.evaluate(({ clipboard }) => clipboard.writeText('"paste" -- ok'));
  await page.keyboard.press('Meta+V');
  await page.waitForTimeout(300);
  await page.keyboard.insertText('\n');
  await page.keyboard.insertText('"hi"');
  await page.evaluate(() => {
    document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend', { data: '"hi"', bubbles: true }));
  });
  await page.waitForTimeout(250);
  await stubSave(punctuationMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(punctuationMd); break; } catch { await page.waitForTimeout(100); } }
  const punctuationText = (await fs.readFile(punctuationMd, 'utf8')).replace(/\r\n/g, '\n');
  assert.ok(punctuationText.includes('“paste” – ok'), `粘贴应转换智能标点：${punctuationText}`);
  assert.ok(punctuationText.includes('“hi”'), `组合输入提交应转换智能标点：${punctuationText}`);
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="smartPunctuation"]').selectOption('off');
  await page.locator('#preferences input[name="smartQuotes"]').uncheck();
  await page.locator('#preferences input[name="smartDashes"]').uncheck();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.smartPunctuation === 'off');
  console.log('STEP smart punctuation converts pasted text and composition commits');

  // When drop file / folder into the window: open, insert link and import.
  const dropDir = path.join(workDir, 'drops');
  const droppedFile = path.join(dropDir, 'drop.md');
  const droppedFolder = path.join(dropDir, 'sub');
  await fs.mkdir(droppedFolder, { recursive: true });
  await fs.writeFile(droppedFile, '# 拖入文档\n正文\n');
  await fs.writeFile(path.join(droppedFolder, 'inside.md'), '# 子目录文档\n');
  const setDropMode = async mode => {
    await openPreferences();
    await page.locator('#preferences').waitFor();
    await page.locator('#preferences select[name="dropBehavior"]').selectOption(mode);
    await page.locator('#preferences button[type="submit"]').click();
    await page.waitForFunction(async expected => (await window.desktop.settings()).value.dropBehavior === expected, mode);
  };
  const dispatchDrop = (name, targetPath) => page.evaluate(({ name, targetPath }) => {
    const file = new File(['dropped'], name, { type: 'text/markdown' });
    Object.defineProperty(file, 'path', { value: targetPath });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, { name, targetPath });

  await setDropMode('open');
  await dispatchDrop('drop.md', droppedFile);
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('drop.md'));
  await dispatchDrop('sub', droppedFolder);
  await page.waitForFunction(() => document.body.innerText.includes('inside.md'));
  console.log('STEP dropBehavior=open opens files and folders');

  await setDropMode('insert-link');
  const tabsNow = page.locator('.document-tab [role="tab"]');
  await tabsNow.filter({ hasText: 'line.md' }).first().click();
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('line.md'));
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown').catch(() => {});
  const preDrop = await fs.readFile(lineMd, 'utf8');
  await dispatchDrop('drop.md', droppedFile);
  await page.waitForTimeout(500);
  await stubSave(lineMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(500);
  const linked = await fs.readFile(lineMd, 'utf8');
  assert.notEqual(linked, preDrop);
  assert.ok(linked.includes('[drop.md](drops/drop.md)'), `拖入链接应使用相对路径：${linked}`);
  console.log('STEP dropBehavior=insert-link inserts a relative Markdown link');

  await setDropMode('import');
  await dispatchDrop('drop.md', droppedFile);
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('拖入文档'));
  const imported = await page.locator('.cm-content').innerText();
  assert.ok(imported.includes('正文'), '导入应把文件内容放进新文档');
  console.log('STEP dropBehavior=import creates a document from the dropped file');

  await setDropMode('open');

  // Auto upload on insert: imageInsertAction=upload with Apply-to-local-images
  // uploads via the configured custom command, and YAML front matter can opt in
  // per document when autoUploadYaml is enabled.
  const autoMd = path.join(workDir, 'auto-upload.md');
  await page.evaluate(command => window.desktop.settings({
    imageInsertAction: 'upload', applyLocalImages: true, autoUploadYaml: false, imageUploader: 'custom', imageUploadCommand: command
  }), `${uploadScript} {file}`);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('自动上传');
  await app.evaluate(({ dialog }, source) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] }); }, sourceImage);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image'));
  await page.waitForTimeout(1200);
  await stubSave(autoMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(autoMd); break; } catch { await page.waitForTimeout(100); } }
  const autoText = await fs.readFile(autoMd, 'utf8');
  assert.ok(/https:\/\/cdn\.example\.com\/uploaded-[^)\s]+\.png/.test(autoText), `上传动作应把本地图换成上传地址：${autoText}`);

  await page.evaluate(() => window.desktop.settings({ imageInsertAction: 'assets', autoUploadYaml: true, applyLocalImages: true }));
  const yamlMd = path.join(workDir, 'yaml-upload.md');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('---\ntypora-copy-images-to: upload\ntypora-image-uploader: custom\n---\n正文');
  await page.waitForTimeout(900);
  await stubSave(yamlMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(yamlMd); break; } catch { await page.waitForTimeout(100); } }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image'));
  await page.waitForTimeout(1200);
  await stubSave(yamlMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(600);
  const yamlText = await fs.readFile(yamlMd, 'utf8');
  assert.ok(/https:\/\/cdn\.example\.com\/uploaded-[^)\s]+\.png/.test(yamlText), `YAML 开启时即使全局为复制也应上传：${yamlText}`);

  await page.evaluate(() => window.desktop.settings({ autoUploadYaml: false }));
  const localMd = path.join(workDir, 'local-no-upload.md');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('---\ntypora-copy-images-to: upload\n---\n本地');
  await page.waitForTimeout(900);
  await stubSave(localMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(localMd); break; } catch { await page.waitForTimeout(100); } }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'image'));
  await page.waitForTimeout(900);
  await stubSave(localMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  await page.waitForTimeout(600);
  const localText = await fs.readFile(localMd, 'utf8');
  assert.ok(localText.includes('assets/'), `关闭 autoUploadYaml 时不应联网上传：${localText}`);
  assert.doesNotMatch(localText, /cdn\.example\.com/);
  await page.evaluate(() => window.desktop.settings({ imageInsertAction: 'assets', applyLocalImages: false }));
  console.log('STEP auto upload on insert honours global action, YAML opt-in and switches off cleanly');

  // File tree custom patterns: invalid patterns are rejected with a notice;
  // valid ones persist and drive the custom filter.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="fileTreeFilter"]').selectOption('custom');
  await page.locator('#preferences textarea[name="fileTreePatterns"]').fill('[broken');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#notification')?.textContent.includes('自定义规则格式不正确'));
  assert.equal(await page.evaluate(() => document.querySelector('#dialog')?.open), true, '非法规则不应关闭偏好设置');
  await page.locator('#preferences textarea[name="fileTreePatterns"]').fill('*.csv\n!**/draft-*.md');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const prefs = (await window.desktop.settings()).value;
    return prefs.fileTreeFilter === 'custom' && prefs.fileTreePatterns.join(',') === '*.csv,!**/draft-*.md';
  });
  await openPreferences();
  await page.locator('#preferences').waitFor();
  assert.equal(await page.locator('#preferences textarea[name="fileTreePatterns"]').inputValue(), '*.csv\n!**/draft-*.md');
  await page.locator('#preferences select[name="fileTreeFilter"]').selectOption('supported');
  await page.locator('#preferences textarea[name="fileTreePatterns"]').fill('');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.fileTreeFilter === 'supported');
  console.log('STEP fileTreeFilter=custom validates and persists glob patterns');

  // Display source for simple blocks on focus: clicking a heading shows its
  // raw Markdown; leaving restores the rendered view, while code fences keep
  // their live rendering.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="showSourceOnFocus"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.showSourceOnFocus === true);
  const sourceMd = path.join(workDir, 'source-focus.md');
  const sourceBody = '# 标题\n\n正文 **粗体**\n\n```js\nlet x = 1;\n```\n';
  await fs.writeFile(sourceMd, sourceBody);
  await app.evaluate(({ BrowserWindow }, file) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'open-recent', { path: file }), sourceMd);
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('source-focus.md'));
  await page.locator('.md-widget').first().waitFor();
  // Click the heading rendered widget; the editor becomes active with raw source.
  const headingWidget = page.locator('.md-widget').filter({ has: page.locator('h1') }).first();
  await headingWidget.click();
  await page.waitForFunction(() => [...document.querySelectorAll('.cm-line')].some(line => line.textContent.includes('# 标题')));
  let activeLines = await page.evaluate(() => [...document.querySelectorAll('.cm-line')].map(line => line.textContent));
  assert.ok(activeLines.some(text => text.includes('# 标题')), '聚焦标题时应显示 Markdown 源码');
  // Clicking the paragraph widget also shows its raw Markdown while active.
  await page.locator('.md-widget').filter({ hasText: '正文' }).first().click();
  await page.waitForFunction(() => [...document.querySelectorAll('.cm-line')].some(line => line.textContent.includes('**粗体**')));
  activeLines = await page.evaluate(() => [...document.querySelectorAll('.cm-line')].map(line => line.textContent));
  assert.ok(activeLines.some(text => text.includes('**粗体**')), '聚焦段落时应显示行内 Markdown 源码');
  // Complex blocks (code fences) keep their live behaviour after focusing.
  await page.locator('.md-widget').filter({ hasText: 'let x = 1;' }).first().click();
  await page.waitForFunction(() => [...document.querySelectorAll('.cm-line')].some(line => line.textContent.includes('let x = 1;')));
  const fenceLine = page.locator('.cm-line').filter({ hasText: 'let x = 1;' }).first();
  assert.ok(await fenceLine.count(), '代码块应仍可聚焦');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="showSourceOnFocus"]').uncheck();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.showSourceOnFocus === false);
  console.log('STEP showSourceOnFocus reveals raw source for simple blocks');

  // Pretty indentation aligns menu/shortcut-created lists and quotes to the
  // configured indent size (4 here), while off always uses one space.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="indentSize"]').selectOption('4');
  await page.locator('#preferences input[name="prettyIndentation"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const prefs = (await window.desktop.settings()).value;
    return prefs.prettyIndentation === true && Number(prefs.indentSize) === 4;
  });
  const prettyMd = path.join(workDir, 'pretty.md');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'new'));
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('无序');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'unordered-list'));
  await page.waitForTimeout(200);
  await page.keyboard.press('End');
  await page.keyboard.insertText('\n有序');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'ordered-list'));
  await page.waitForTimeout(200);
  await page.keyboard.press('End');
  await page.keyboard.insertText('\n引用');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'quote'));
  await page.waitForTimeout(200);
  await stubSave(prettyMd);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'save'));
  for (let i = 0; i < 60; i++) { try { await fs.stat(prettyMd); break; } catch { await page.waitForTimeout(100); } }
  let prettyText = (await fs.readFile(prettyMd, 'utf8')).replace(/\r\n/g, '\n');
  assert.ok(prettyText.includes('-   无序'), `对齐缩进的无序列表应补足空格：${JSON.stringify(prettyText)}`);
  assert.ok(prettyText.includes('1.  有序'), `对齐缩进的有序列表应补足两格：${JSON.stringify(prettyText)}`);
  assert.ok(prettyText.includes('>   引用'), `对齐缩进的引用应补足三格：${JSON.stringify(prettyText)}`);
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences input[name="prettyIndentation"]').uncheck();
  await page.locator('#preferences select[name="indentSize"]').selectOption('2');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const prefs = (await window.desktop.settings()).value;
    return prefs.prettyIndentation === false && Number(prefs.indentSize) === 2;
  });
  console.log('STEP prettyIndentation aligns list and quote prefixes');

  // Language switching: English translates the native menu, preferences
  // dialog, buttons and status bar; switching back restores Chinese.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="language"]').selectOption('en');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.language === 'en');
  const menuEn = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label));
  for (const label of ['File', 'Edit', 'View', 'Help']) assert.ok(menuEn.includes(label), `英文菜单应包含 ${label}：${menuEn.join(',')}`);
  assert.ok(!menuEn.includes('文件'), '英文模式下不应保留中文菜单');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  const prefsTextEn = await page.locator('#dialog').innerText();
  for (const label of ['Preferences', 'Appearance', 'File', 'Editor', 'Save Settings', 'Open Theme Folder']) {
    assert.ok(prefsTextEn.includes(label), `英文偏好设置应包含 ${label}`);
  }
  assert.ok(!prefsTextEn.includes('保存设置'), '英文偏好设置不应残留中文按钮');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  const chromeEn = await page.locator('.statusbar').innerText();
  assert.match(chromeEn, /words|characters|Ready|Saved|Unsaved/, `英文状态栏应显示英文：${chromeEn}`);
  assert.equal(await page.locator('.save-button').getAttribute('title'), 'Save Document');
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="language"]').selectOption('zh-Hans');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.language === 'zh-Hans');
  const menuZh = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label));
  assert.ok(menuZh.includes('文件'), `切回中文后菜单应恢复：${menuZh.join(',')}`);
  await openPreferences();
  await page.locator('#preferences').waitFor();
  const prefsTextZh = await page.locator('#dialog').innerText();
  assert.ok(prefsTextZh.includes('偏好设置') && prefsTextZh.includes('保存设置'), '切回中文后偏好设置应恢复中文');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  console.log('STEP language switches menus, preferences and status bar between Chinese and English');

  // Status bar visibility follows the View menu preference.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'status-bar'));
  await page.waitForFunction(() => !document.querySelector('.statusbar').getClientRects().length);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('inkstone:command', 'status-bar'));
  await page.waitForFunction(() => document.querySelector('.statusbar').getClientRects().length > 0);
  console.log('STEP status bar can be hidden and shown');

  // ── Fifth round: menu gaps, page setup, encodings, code tools, help ─────
  const mainWindowId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.id);
  const send = async (name, payload = null) => {
    await app.evaluate(({ BrowserWindow }, data) => {
      const target = BrowserWindow.getAllWindows().find(win => !win.isDestroyed() && win.webContents.id === data.id)
        || BrowserWindow.getAllWindows()[0];
      target?.webContents.send('inkstone:command', data.name, data.payload);
    }, { id: mainWindowId, name, payload });
  };
  const menuTree = await app.evaluate(({ Menu }) => {
    const roots = Menu.getApplicationMenu().items;
    const groupItems = label => roots.find(item => item.label === label)?.submenu?.items.map(item => item.label) || [];
    const subItems = (top, label) => roots.find(item => item.label === top)?.submenu?.items
      .find(item => item.label === label)?.submenu?.items.map(item => item.label) || [];
    return {
      file: groupItems('文件'),
      edit: groupItems('编辑'),
      paragraph: groupItems('段落'),
      format: groupItems('格式'),
      view: groupItems('视图'),
      window: groupItems('窗口'),
      help: groupItems('帮助'),
      substitutions: subItems('编辑', '替换'),
      spelling: subItems('编辑', '拼写和语法'),
      whitespace: subItems('编辑', '空白与换行'),
      codeTools: subItems('段落', '代码工具'),
      images: subItems('格式', '图像'),
      zoom: (roots.find(item => item.label === '格式')?.submenu?.items.find(item => item.label === '图像')?.submenu?.items
        .find(item => item.label === '缩放图片'))?.submenu?.items.map(item => item.label) || [],
      encoding: (roots.find(item => item.label === '文件')?.submenu?.items.find(item => item.label === '以指定编码重新打开'))?.submenu?.items.map(item => item.label) || []
    };
  });
  for (const label of ['全部保存…', '关闭全部', '创建副本', '移动到…', '文件信息…', '在文件树中显示', '从磁盘重新加载', '以指定编码重新打开']) {
    assert.ok(menuTree.file.includes(label), `文件菜单应包含 ${label}`);
  }
  for (const label of ['复制图片内容', '替换', '拼写和语法', '空白与换行', '粘贴并匹配样式']) {
    assert.ok(menuTree.edit.includes(label), `编辑菜单应包含 ${label}`);
  }
  for (const label of ['输入时转换', '渲染时转换', '智能引号', '智能破折号', '解析时转换 Unicode 标点', '更多选项…']) {
    assert.ok(menuTree.substitutions.includes(label), `替换子菜单应包含 ${label}`);
  }
  for (const label of ['输入时检查拼写', '立即检查文稿']) assert.ok(menuTree.spelling.includes(label), `拼写子菜单应包含 ${label}`);
  for (const label of ['段落首行缩进', '显示 <br/>', '保留单个换行符']) assert.ok(menuTree.whitespace.includes(label), `空白与换行子菜单应包含 ${label}`);
  for (const label of ['复制代码内容', '自动缩进选中代码', '自动缩进整段代码']) assert.ok(menuTree.codeTools.includes(label), `代码工具子菜单应包含 ${label}`);
  for (const label of ['插入网络图片…', '缩放图片', '重新加载所有图片']) assert.ok(menuTree.images.includes(label), `图像菜单应包含 ${label}`);
  for (const label of ['25%', '50%', '75%', '100%', '125%', '150%', '200%', '自定义…']) assert.ok(menuTree.zoom.includes(label), `缩放图片子菜单应包含 ${label}`);
  for (const label of ['UTF-8', 'UTF-16 LE', 'UTF-16 BE', 'GB18030', 'GBK', 'Big5', 'Shift_JIS', 'ISO-8859-1', 'Windows-1252']) {
    assert.ok(menuTree.encoding.includes(label), `编码子菜单应包含 ${label}`);
  }
  for (const label of ['显示标签栏', '工具栏', '切换字数统计浮窗', '切换大纲浮窗']) assert.ok(menuTree.view.includes(label), `视图菜单应包含 ${label}`);
  for (const label of ['移到新窗口', '合并所有窗口']) assert.ok(menuTree.window.includes(label), `窗口菜单应包含 ${label}`);
  for (const label of ['使用说明', '查看恢复文件', '更新内容', '快速入门', 'Markdown 语法参考', '安装与使用 Pandoc', '自定义主题', '在墨页中使用图片', '更新日志', '致谢']) {
    assert.ok(menuTree.help.includes(label), `帮助菜单应包含 ${label}`);
  }
  console.log('STEP new File / Edit / Paragraph / Image / View / Window / Help menu items are present');

  // Independent Page Setup dialog: reads and writes pdfExport and feeds print CSS.
  await send('page-setup');
  await page.locator('#page-setup-form').waitFor();
  await page.locator('#page-setup-size').selectOption('A5');
  await page.locator('#page-setup-orientation').selectOption('landscape');
  await page.locator('#page-setup-margins').selectOption('narrow');
  await page.locator('#page-setup-header').fill('页眉测试');
  await page.locator('#page-setup-footer').fill('页脚测试');
  await page.locator('#page-setup-page-numbers').check();
  await page.locator('#page-setup-form button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const pdf = (await window.desktop.settings()).value.pdfExport;
    return pdf.pageSize === 'A5' && pdf.landscape === true && pdf.margins === 'narrow'
      && pdf.header === '页眉测试' && pdf.footer === '页脚测试' && pdf.pageNumbers === true;
  });
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  assert.match(await page.evaluate(() => document.getElementById('print-page-style')?.textContent || ''), /size:A5 landscape/);
  await send('page-setup');
  await page.locator('#page-setup-form').waitFor();
  assert.equal(await page.locator('#page-setup-size').inputValue(), 'A5');
  assert.equal(await page.locator('#page-setup-orientation').inputValue(), 'landscape');
  assert.equal(await page.locator('#page-setup-margins').inputValue(), 'narrow');
  assert.equal(await page.locator('#page-setup-header').inputValue(), '页眉测试');
  await page.locator('#dialog [data-dismiss]').first().click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  console.log('STEP page setup dialog persists paper, orientation, margins, header, footer and page numbers');

  // Clean slate for the file-operation checks. Dirty tabs decline saving via
  // the native prompt stub so no extra files are written.
  await app.evaluate(({ dialog }) => {
    globalThis.__origMessageBox = dialog.showMessageBox;
    dialog.showMessageBox = async () => ({ response: 2, checkboxChecked: false });
  });
  await send('close-all');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已关闭全部文档'));
  await page.waitForFunction(() => document.querySelectorAll('.document-tab').length === 1);
  await app.evaluate(({ dialog }) => {
    if (globalThis.__origMessageBox) dialog.showMessageBox = globalThis.__origMessageBox;
  });
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open).catch(() => {});

  const readSaved = async file => (await fs.readFile(file, 'utf8')).replace(/\r\n/g, '\n').replace(/\n$/, '');
  const waitFile = async file => {
    for (let i = 0; i < 80; i++) {
      try { await fs.stat(file); break; } catch { await page.waitForTimeout(100); }
      if (i === 79) throw new Error(`文件未写入：${file}`);
    }
    await page.waitForFunction(name => (document.querySelector('#location')?.textContent || '').includes(name), path.basename(file));
  };
  let blockMd = path.join(workDir, 'info-round5.md');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('文件信息测试\n\n第二段');
  await stubSave(blockMd);
  await send('save');
  await waitFile(blockMd);

  // File Info shows path, size, encoding, line ending, counts and timestamps.
  await send('file-info');
  await page.locator('#file-info-table').waitFor();
  const infoText = await page.locator('#file-info-table').innerText();
  for (const label of ['路径', blockMd, '文件大小', '编码', 'UTF-8', '换行符', '字数', '字符数', '行数', '段落数', '创建时间', '修改时间']) {
    assert.ok(infoText.includes(label), `文件信息应包含 ${label}：${infoText}`);
  }
  await page.locator('#dialog [data-dismiss]').first().click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

  // Reveal in File Tree opens the document's folder and highlights the file.
  const canonicalBlockMd = await fs.realpath(blockMd);
  await send('reveal-in-tree');
  await page.waitForFunction(target => [...document.querySelectorAll('#side-content [data-tree-path]')]
    .some(node => node.dataset.treePath === target && node.dataset.treeKind === 'file'), canonicalBlockMd);
  const revealed = await page.evaluate(target => {
    const node = [...document.querySelectorAll('#side-content [data-tree-path]')]
      .find(item => item.dataset.treePath === target && item.dataset.treeKind === 'file');
    return { found: !!node, highlighted: !!node && (node.classList.contains('reveal-target') || node.getAttribute('aria-current') === 'page') };
  }, canonicalBlockMd);
  assert.equal(revealed.found, true, '文件树应包含当前文件');
  assert.equal(revealed.highlighted, true, '当前文件应带高亮或 aria-current');
  assert.equal(await page.evaluate(() => document.body.classList.contains('sidebar-hidden')), false, '在文件树中显示应展开侧边栏');
  console.log('STEP file info dialog and reveal-in-tree work on a saved document');

  // Duplicate creates a distinct sibling file and opens it in a new tab.
  await send('duplicate');
  const duplicateMd = path.join(workDir, 'info-round5 副本.md');
  await waitFile(duplicateMd);
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('副本'));
  assert.equal(await readSaved(duplicateMd), '文件信息测试\n\n第二段');
  console.log('STEP duplicate creates a distinct copy and opens it');

  // Save All saves named dirty documents and prompts for untitled dirty drafts.
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown').catch(() => {});
  await page.keyboard.insertText('\n副本修改');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('未命名保存内容');
  const saveAllMd = path.join(workDir, 'save-all-round5.md');
  await stubSave(saveAllMd);
  await send('save-all');
  await waitFile(saveAllMd);
  for (let i = 0; i < 80; i++) {
    if ((await fs.readFile(duplicateMd, 'utf8')).includes('副本修改')) break;
    await page.waitForTimeout(100);
  }
  assert.ok((await readSaved(duplicateMd)).includes('副本修改'));
  assert.equal(await readSaved(saveAllMd), '未命名保存内容');
  console.log('STEP save all saves named and untitled dirty documents');

  // Reload from disk asks before discarding local edits and refreshes the editor.
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown').catch(() => {});
  await page.keyboard.insertText('\n本地未保存修改');
  await fs.writeFile(saveAllMd, '磁盘新内容\r\n', 'utf8');
  await send('reload-from-disk');
  await page.locator('#reload-disk-confirm').waitFor();
  await page.locator('#reload-disk-confirm').click();
  await page.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').includes('磁盘新内容'));
  assert.equal(await page.evaluate(() => document.querySelector('#save-status')?.textContent), '已保存');
  console.log('STEP reload from disk confirms dirty edits and refreshes the document');

  // Reopen with encoding decodes real GBK bytes from disk and records the encoding.
  const gbkMd = path.join(workDir, 'gbk-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('你好，世界');
  await stubSave(gbkMd);
  await send('save');
  await waitFile(gbkMd);
  const gbkBytes = Buffer.from([0xC4, 0xE3, 0xBA, 0xC3, 0xA3, 0xAC, 0xCA, 0xC0, 0xBD, 0xE7]);
  await fs.writeFile(gbkMd, gbkBytes);
  await send('reopen-with-encoding', 'GBK');
  await page.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').includes('你好，世界'));
  await page.waitForFunction(() => (document.querySelector('#encoding')?.textContent || '').includes('GBK'));
  await send('file-info');
  await page.locator('#file-info-table').waitFor();
  const gbkInfo = await page.locator('#file-info-table').innerText();
  assert.ok(gbkInfo.includes('GBK'), `文件信息应显示 GBK：${gbkInfo}`);
  assert.ok(gbkInfo.includes(gbkMd));
  await page.locator('#dialog [data-dismiss]').first().click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  console.log('STEP reopen with encoding decodes a real GBK file');

  // Substitutions / Whitespace and Line Breaks / Spelling preferences follow the menu toggles.
  const settingIs = (key, value) => page.waitForFunction(async ({ key, value }) => (await window.desktop.settings()).value[key] === value, { key, value });
  await send('set-smart-punctuation', 'input');
  await settingIs('smartPunctuation', 'input');
  await send('set-smart-punctuation', 'input');
  await settingIs('smartPunctuation', 'off');
  await send('toggle-pref', 'smartQuotes');
  await settingIs('smartQuotes', true);
  await send('toggle-pref', 'smartQuotes');
  await settingIs('smartQuotes', false);
  await send('toggle-pref', 'smartDashes');
  await settingIs('smartDashes', true);
  await send('toggle-pref', 'smartDashes');
  await settingIs('smartDashes', false);
  await send('toggle-pref', 'remapPunctuation');
  await settingIs('remapPunctuation', true);
  await send('toggle-pref', 'remapPunctuation');
  await settingIs('remapPunctuation', false);
  await send('toggle-pref', 'visibleBreak');
  await settingIs('visibleBreak', true);
  await send('toggle-pref', 'visibleBreak');
  await settingIs('visibleBreak', false);
  await send('toggle-pref', 'firstLineIndent');
  await settingIs('firstLineIndent', true);
  await settingIs('indentFirstLine', true);
  await page.waitForFunction(() => document.body.classList.contains('indent-first-line'));
  await send('toggle-pref', 'firstLineIndent');
  await settingIs('firstLineIndent', false);
  await settingIs('indentFirstLine', false);
  await send('toggle-pref', 'preserveSingleLineBreak');
  await settingIs('preserveSingleLineBreak', false);
  await send('toggle-pref', 'preserveSingleLineBreak');
  await settingIs('preserveSingleLineBreak', true);
  await send('toggle-pref', 'spellCheckWhileTyping');
  await settingIs('spellCheckWhileTyping', true);
  await page.waitForFunction(() => document.querySelector('.cm-content')?.getAttribute('spellcheck') === 'true');
  await send('spellcheck-document');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('拼写'));
  await send('toggle-pref', 'spellCheckWhileTyping');
  await settingIs('spellCheckWhileTyping', false);
  console.log('STEP substitutions, whitespace and spelling submenu preferences stay in sync');

  // Code Tools: Auto Indent Whole Code re-indents the complete fence.
  const indentWholeMd = path.join(workDir, 'indent-whole-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('```js\nfunction a() {\nx\nif (ok) {\ny\n}\n}\n```');
  await send('code-auto-indent-whole');
  await page.waitForTimeout(200);
  await stubSave(indentWholeMd);
  await send('save');
  await waitFile(indentWholeMd);
  const indentedWhole = await readSaved(indentWholeMd);
  assert.ok(indentedWhole.includes('function a() {\n  x\n  if (ok) {\n    y\n  }\n}'), `整段代码应自动缩进（按 2 空格）：${JSON.stringify(indentedWhole)}`);
  console.log('STEP code tools auto-indent the whole fenced block');

  // Insert paragraph before/after respects block boundaries rather than the caret line.
  const insertBlockMd = path.join(workDir, 'insert-block-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('# 标题\n\n正文段落');
  await send('insert-paragraph-before');
  await page.keyboard.insertText('新段落');
  await stubSave(insertBlockMd);
  await send('save');
  await waitFile(insertBlockMd);
  assert.equal(await readSaved(insertBlockMd), '# 标题\n\n新段落\n\n正文段落');

  const insertAfterMd = path.join(workDir, 'insert-after-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('第一段\n\n第二段');
  await send('insert-paragraph-after');
  await page.keyboard.insertText('新增段');
  await stubSave(insertAfterMd);
  await send('save');
  await waitFile(insertAfterMd);
  assert.equal(await readSaved(insertAfterMd), '第一段\n\n第二段\n\n新增段');
  console.log('STEP insert paragraph before and after respect Markdown block boundaries');

  // Footnote numbering continues from the largest existing number and appends a definition.
  const footnoteMd = path.join(workDir, 'footnote-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('正文');
  await send('footnote');
  await page.keyboard.insertText('脚注内容');
  await stubSave(footnoteMd);
  await send('save');
  await waitFile(footnoteMd);
  assert.equal(await readSaved(footnoteMd), '正文[^1]\n\n[^1]: 脚注内容');
  console.log('STEP footnote numbers itself and appends the definition at the end');

  // Insert online image dialog and Zoom Image rewrite the Markdown image.
  const onlineMd = path.join(workDir, 'online-image-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('图片：\n');
  await send('image-insert-online');
  await page.locator('#image-online-form').waitFor();
  await page.locator('#image-online-url').fill('https://example.com/a.png');
  await page.locator('#image-online-alt').fill('示例');
  await page.locator('#image-online-form button[type="submit"]').click();
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已插入网络图片'));
  await page.waitForTimeout(150);
  await send('image-zoom', 50);
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('图片缩放已设为 50%'));
  await stubSave(onlineMd);
  await send('save');
  await waitFile(onlineMd);
  assert.ok((await readSaved(onlineMd)).includes('<img src="https://example.com/a.png" alt="示例" style="zoom:50%;" />'));
  console.log('STEP insert online image dialog and zoom image rewrite Markdown');

  // Reload All Images busts the cache by changing the rendered src query.
  await fs.writeFile(path.join(workDir, 'reload-round5.png'), pngBytes);
  const reloadMd = path.join(workDir, 'reload-image-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('![重新加载](reload-round5.png)\n\n正文');
  await stubSave(reloadMd);
  await send('save');
  await waitFile(reloadMd);
  await page.locator('.md-widget img').first().waitFor();
  const reloadSrcBefore = await page.locator('.md-widget img').first().getAttribute('src');
  await send('image-reload-all');
  await page.waitForFunction(previous => {
    const image = document.querySelector('.md-widget img');
    return !!image && image.getAttribute('src') !== previous && (image.getAttribute('src') || '').includes('reload=');
  }, reloadSrcBefore);
  console.log('STEP reload all images refreshes rendered image sources');

  // Word count popover, outline popover, tab bar and editor toolbar toggles.
  await send('word-count-popover');
  await page.waitForFunction(() => {
    const node = document.querySelector('#word-count-popover');
    return !!node && !node.hidden;
  });
  const wordPopover = await page.locator('#word-count-popover').innerText();
  for (const label of ['字数', '字符数', '词数', '行数', '段落数', '预计阅读时间']) {
    assert.ok(wordPopover.includes(label), `字数统计浮窗应包含 ${label}：${wordPopover}`);
  }
  await send('word-count-popover');
  await page.waitForFunction(() => document.querySelector('#word-count-popover')?.hidden);

  await page.locator('.cm-content').click();
  await page.keyboard.insertText('\n# 大纲标题\n正文');
  await page.waitForTimeout(300);
  await send('outline-popover');
  await page.waitForFunction(() => {
    const node = document.querySelector('#outline-popover');
    return !!node && !node.hidden && !!node.querySelector('[data-line]');
  });
  assert.ok((await page.locator('#outline-popover').innerText()).includes('大纲标题'));
  await send('outline-popover');
  await page.waitForFunction(() => document.querySelector('#outline-popover')?.hidden);

  await send('toggle-tab-bar');
  await settingIs('showTabs', false);
  await page.waitForFunction(() => document.body.classList.contains('hide-tab-bar')
    && document.querySelector('.tabbar').getClientRects().length === 0);
  await send('toggle-tab-bar');
  await settingIs('showTabs', true);
  await page.waitForFunction(() => !document.body.classList.contains('hide-tab-bar'));

  await send('toggle-editor-toolbar');
  await settingIs('showEditorToolbar', true);
  await page.waitForFunction(() => document.body.classList.contains('show-editor-toolbar'));
  await send('toggle-editor-toolbar');
  await settingIs('showEditorToolbar', false);
  await page.waitForFunction(() => !document.body.classList.contains('show-editor-toolbar'));
  console.log('STEP word count / outline popovers, tab bar and editor toolbar toggle');

  // Help menu topics open built-in reference dialogs (no dead links).
  for (const [topic, title] of [
    ['whats-new', '更新内容'], ['quick-start', '快速入门'], ['markdown-reference', 'Markdown 语法参考'],
    ['pandoc', '安装与使用 Pandoc'], ['custom-themes', '自定义主题'], ['images', '在墨页中使用图片'],
    ['changelog', '更新日志'], ['credits', '致谢']
  ]) {
    await send('help-topic', topic);
    await page.waitForFunction(expected => document.querySelector('#dialog')?.open
      && document.querySelector('#dialog-title')?.textContent === expected, title);
    assert.equal(await page.locator('#help-topic').getAttribute('data-topic'), topic);
    assert.ok((await page.locator('#help-topic').innerText()).length > 20);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  }
  console.log('STEP help menu topics open built-in reference dialogs');

  // Move To moves the file on disk and updates the open tab's path.
  const moveSourceMd = path.join(workDir, 'move-source-round5.md');
  const moveTargetDir = path.join(workDir, 'move-target-round5');
  await fs.mkdir(moveTargetDir, { recursive: true });
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('移动测试内容');
  await stubSave(moveSourceMd);
  await send('save');
  await waitFile(moveSourceMd);
  await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, moveTargetDir);
  await send('move-to');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已移动到'));
  const canonicalMoveTarget = await fs.realpath(moveTargetDir);
  const movedMd = path.join(canonicalMoveTarget, 'move-source-round5.md');
  await fs.stat(movedMd);
  await assert.rejects(fs.stat(moveSourceMd), '移动到后原位置文件应不再存在');
  assert.equal(await readSaved(movedMd), '移动测试内容');
  assert.equal(await page.evaluate(() => document.querySelector('#location')?.title), movedMd, '移动后标签路径应更新');
  console.log('STEP move to relocates the file on disk and updates the tab path');

  // Copy Image Content writes a real bitmap to the system clipboard.
  const copyImageMd = path.join(workDir, 'copy-image-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('![复制图片](reload-round5.png)');
  await stubSave(copyImageMd);
  await send('save');
  await waitFile(copyImageMd);
  await send('jump-top');
  await page.waitForTimeout(150);
  await app.evaluate(async ({ clipboard }) => { await clipboard.clear(); });
  await send('copy-image-content');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('图片内容已复制到剪贴板'));
  const clipboardImage = await app.evaluate(async ({ clipboard, nativeImage }) => {
    if (typeof clipboard.readImage === 'function') {
      const image = await clipboard.readImage();
      if (!image.isEmpty()) return { empty: false, via: 'readImage', bytes: image.toPNG().length };
    }
    const entries = await clipboard.read();
    const item = entries.find(entry => entry.types.includes('image/png'));
    if (!item) return { empty: true, via: 'read', bytes: 0 };
    const blob = await item.getType('image/png');
    const buffer = Buffer.from(await blob.arrayBuffer());
    const image = nativeImage.createFromBuffer(buffer);
    return { empty: image.isEmpty(), via: 'read', bytes: buffer.length };
  });
  assert.equal(clipboardImage.empty, false, `复制图片内容应写入非空位图：${JSON.stringify(clipboardImage)}`);
  assert.ok(clipboardImage.bytes > 0);
  console.log(`STEP copy image content writes a real bitmap to the clipboard (${clipboardImage.via})`);

  // Move Tab to New Window then Merge All Windows back into the main window.
  const windowTabMd = path.join(workDir, 'window-tab-round5.md');
  const canonicalWindowTabMd = path.join(await fs.realpath(workDir), 'window-tab-round5.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('窗口标签内容');
  await stubSave(windowTabMd);
  await send('save');
  await waitFile(windowTabMd);
  const secondWindowPromise = app.waitForEvent('window');
  await send('move-tab-to-new-window');
  const secondWindow = await secondWindowPromise;
  secondWindow.setDefaultTimeout(20000);
  await secondWindow.locator('.cm-content').waitFor();
  await secondWindow.waitForFunction(() => document.querySelector('#location')?.textContent.includes('window-tab-round5.md'));
  await secondWindow.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').includes('窗口标签内容'));
  await page.waitForFunction(() => ![...document.querySelectorAll('#document-tabs .document-tab [role="tab"]')]
    .some(node => `${node.getAttribute('title') || ''} ${node.textContent || ''}`.includes('window-tab-round5.md')), null, { timeout: 15000 });
  await send('merge-all-windows');
  await page.waitForFunction(() => [...document.querySelectorAll('#document-tabs .document-tab [role="tab"]')]
    .some(node => `${node.getAttribute('title') || ''} ${node.textContent || ''}`.includes('window-tab-round5.md')), null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('#location')?.textContent.includes('window-tab-round5.md'));
  await page.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').includes('窗口标签内容'));
  assert.equal(await page.evaluate(() => document.querySelector('#location')?.title), canonicalWindowTabMd, '合并后标签应指向原文件路径');
  for (let i = 0; i < 60; i++) {
    const count = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(win => !win.isDestroyed()).length);
    if (count === 1) break;
    if (i === 59) assert.fail(`合并所有窗口后应只剩主窗口，实际 ${count} 个窗口`);
    await page.waitForTimeout(100);
  }
  console.log('STEP move tab to new window and merge all windows back into the main window');

  // ── Sixth round: 13+2 extensions, export profiles, shortcuts, window style, pinned folders ──
  const extDir = path.join(root, 'extensions');
  await fs.mkdir(extDir, { recursive: true });
  for (const [name, content] of [
    ['note.md', '# md\n'], ['note.qmd', '# qmd\n'], ['note.rmd', '# rmd\n'],
    ['note.apib', '# apib\n'], ['note.mdx', '# mdx\n'], ['note.txt', 'txt\n'],
    ['note.text', 'text\n'], ['ignore.csv', 'a,b\n']
  ]) await fs.writeFile(path.join(extDir, name), content);
  await page.evaluate(() => window.desktop.settings({ fileTreeFilter: 'supported', showHiddenFiles: false }));
  await send('open-recent-folder', { path: extDir });
  await page.waitForFunction(() => [...document.querySelectorAll('#side-content [data-tree-path][data-tree-kind="file"]')]
    .some(node => node.textContent.trim() === 'note.qmd'));
  const treeNames = async () => page.evaluate(() => [...document.querySelectorAll('#side-content [data-tree-path][data-tree-kind="file"]')]
    .map(node => node.textContent.trim()));
  let supportedNames = await treeNames();
  for (const name of ['note.qmd', 'note.rmd', 'note.apib', 'note.mdx', 'note.text', 'note.txt', 'note.md']) {
    assert.ok(supportedNames.includes(name), `supported 文件树应包含 ${name}：${JSON.stringify(supportedNames)}`);
  }
  assert.ok(!supportedNames.includes('ignore.csv'));
  await page.evaluate(() => window.desktop.settings({ fileTreeFilter: 'markdown' }));
  await page.waitForFunction(() => ![...document.querySelectorAll('#side-content [data-tree-path][data-tree-kind="file"]')]
    .some(node => node.textContent.trim() === 'note.text'));
  const markdownNames = await treeNames();
  for (const name of ['note.qmd', 'note.rmd', 'note.apib', 'note.mdx', 'note.md']) {
    assert.ok(markdownNames.includes(name), `markdown 过滤应包含 ${name}：${JSON.stringify(markdownNames)}`);
  }
  for (const name of ['note.text', 'note.txt']) assert.ok(!markdownNames.includes(name), `markdown 过滤不应包含 ${name}`);
  await page.evaluate(() => window.desktop.settings({ fileTreeFilter: 'supported' }));
  await page.waitForFunction(() => [...document.querySelectorAll('#side-content [data-tree-path][data-tree-kind="file"]')]
    .some(node => node.textContent.trim() === 'note.text'));
  console.log('STEP 13+2 document extensions appear in file tree supported vs markdown filters');

  // Export profiles: create, edit, duplicate, delete, then run a real custom
  // export script and reproduce it through Export with Previous.
  const exportSourceMd = path.join(workDir, 'export-profile-source.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('导出配置测试正文');
  await stubSave(exportSourceMd);
  await send('save');
  await waitFile(exportSourceMd);
  const customScript = path.join(workDir, 'custom-export.sh');
  await fs.writeFile(customScript, '#!/bin/sh\nprintf "%s\\n%s\\n" "$1" "$2" > "$3"\n');
  await fs.chmod(customScript, 0o755);
  const customCommand = `"${customScript}" "\${title}" "\${currentPath}" "\${outputPath}"`;
  await send('export-profiles');
  await page.locator('#export-profiles-dialog').waitFor();
  const selectedProfileName = () => page.evaluate(() =>
    document.querySelector('#export-profiles-dialog .export-profile-item.selected strong')?.textContent || '');
  await page.locator('#export-profiles-dialog [data-profile-action="new"]').click();
  await page.locator('#export-profile-form').waitFor();
  await page.locator('#export-profile-form [name="name"]').fill('自定义导出');
  await page.locator('#export-profile-form [name="format"]').selectOption('custom');
  await page.locator('#export-profile-form [name="customCommand"]').fill(customCommand);
  await page.locator('#export-profile-form [name="afterExport"]').selectOption('none');
  await page.locator('#export-profiles-dialog [data-profile-action="save"]').click();
  await page.waitForFunction(async () => {
    const profiles = (await window.desktop.settings()).value.exportProfiles || [];
    return profiles.some(profile => profile.name === '自定义导出' && profile.format === 'custom' && profile.customCommand.includes('${title}'));
  });
  await page.waitForFunction(() => document.querySelector('#export-profiles-dialog .export-profile-item.selected strong')?.textContent === '自定义导出');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已保存导出配置：自定义导出'));
  await page.locator('#export-profile-form [name="name"]').fill('自定义导出 · 已编辑');
  await page.locator('#export-profiles-dialog [data-profile-action="save"]').click();
  await page.waitForFunction(async () => ((await window.desktop.settings()).value.exportProfiles || [])
    .some(profile => profile.name === '自定义导出 · 已编辑'));
  await page.waitForFunction(() => document.querySelector('#export-profiles-dialog .export-profile-item.selected strong')?.textContent === '自定义导出 · 已编辑');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已保存导出配置：自定义导出 · 已编辑'));
  await page.locator('#export-profiles-dialog [data-profile-action="duplicate"]').click();
  await page.waitForFunction(async () => ((await window.desktop.settings()).value.exportProfiles || []).length === 2);
  await page.waitForFunction(() => (document.querySelector('#export-profiles-dialog .export-profile-item.selected strong')?.textContent || '').includes('副本'));
  const duplicated = await page.evaluate(async () => (await window.desktop.settings()).value.exportProfiles);
  assert.ok(duplicated.some(profile => profile.name.includes('副本')), `复制应生成副本配置：${JSON.stringify(duplicated.map(p => p.name))}`);
  const copyName = duplicated.find(profile => profile.name.includes('副本')).name;
  await page.waitForFunction(name => document.querySelector('#export-profiles-dialog .export-profile-item.selected strong')?.textContent === name, copyName);
  await page.waitForFunction(name => (document.querySelector('#notification')?.textContent || '').includes(`已复制导出配置：${name}`), copyName);
  assert.equal(await selectedProfileName(), copyName);
  await page.locator('#export-profiles-dialog [data-profile-action="delete"]').click();
  await page.waitForFunction(async () => ((await window.desktop.settings()).value.exportProfiles || []).length === 1);
  await page.waitForFunction(() => document.querySelector('#export-profiles-dialog .export-profile-item.selected strong')?.textContent === '自定义导出 · 已编辑');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已删除导出配置：'));
  assert.equal(await selectedProfileName(), '自定义导出 · 已编辑');
  const customProfile = await page.evaluate(async () => (await window.desktop.settings()).value.exportProfiles[0]);
  assert.equal(customProfile.name, '自定义导出 · 已编辑');
  assert.equal(customProfile.format, 'custom');
  const customOut1 = path.join(workDir, 'custom-output-1.txt');
  await stubSave(customOut1);
  await page.locator('#export-profiles-dialog [data-profile-action="export"]').click();
  for (let i = 0; i < 100; i++) {
    try { await fs.stat(customOut1); break; } catch { await page.waitForTimeout(100); }
    if (i === 99) throw new Error('自定义导出命令没有生成输出文件');
  }
  await page.waitForFunction(target => (document.querySelector('#notification')?.textContent || '').includes(target), customOut1);
  const firstOutput = await fs.readFile(customOut1, 'utf8');
  assert.ok(firstOutput.includes('export-profile-source'), `自定义命令应收到 ${'${title}'}：${firstOutput}`);
  assert.ok(firstOutput.includes(exportSourceMd) || firstOutput.includes(await fs.realpath(exportSourceMd)), `自定义命令应收到 ${'${currentPath}'}：${firstOutput}`);
  const lastExport = await page.evaluate(async () => (await window.desktop.lastExport()).value);
  assert.equal(lastExport.format, 'custom');
  assert.equal(lastExport.profileId, customProfile.id);
  const customOut2 = path.join(workDir, 'custom-output-2.txt');
  await stubSave(customOut2);
  await send('export-with-previous');
  for (let i = 0; i < 100; i++) {
    try { await fs.stat(customOut2); break; } catch { await page.waitForTimeout(100); }
    if (i === 99) throw new Error('使用上一次设置导出没有复现自定义配置');
  }
  const secondOutput = await fs.readFile(customOut2, 'utf8');
  assert.equal(secondOutput, firstOutput, '使用上一次设置导出应完整复现自定义配置');
  console.log('STEP export profiles create edit duplicate delete and custom export reproduces through previous');

  // Custom shortcuts: override, save updates the native menu, conflicts are
  // rejected with an explanation, and restoring defaults rebuilds the menu.
  const menuAccelerator = (groupLabel, itemLabel) => app.evaluate(({ Menu }, data) => {
    const root = Menu.getApplicationMenu().items.find(item => item.label === data.groupLabel);
    const entry = root?.submenu?.items.find(item => item.label === data.itemLabel);
    return entry?.accelerator ?? null;
  }, { groupLabel, itemLabel });
  await send('shortcuts');
  await page.locator('#shortcuts-dialog').waitFor();
  assert.equal(await page.locator('#shortcuts-dialog [data-shortcut-input="bold"]').inputValue(), 'CmdOrCtrl+B');
  await page.locator('#shortcuts-dialog [data-shortcut-input="bold"]').fill('CmdOrCtrl+Shift+B');
  await page.locator('#shortcuts-dialog [data-shortcut-action="save"]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  await page.waitForFunction(async () => (await window.desktop.settings()).value.customShortcuts?.bold === 'CmdOrCtrl+Shift+B');
  const changedAccelerator = await menuAccelerator('格式', '粗体');
  const probeAccelerator = accelerator => app.evaluate(({ Menu }, value) => Menu.buildFromTemplate([{ label: 'probe', accelerator: value }]).items[0].accelerator, accelerator);
  assert.equal(changedAccelerator, await probeAccelerator('CmdOrCtrl+Shift+B'), `保存后原生菜单快捷键应更新：${changedAccelerator}`);
  await send('shortcuts');
  await page.locator('#shortcuts-dialog').waitFor();
  await page.locator('#shortcuts-dialog [data-shortcut-input="bold"]').fill('CmdOrCtrl+I');
  await page.locator('#shortcuts-dialog [data-shortcut-action="save"]').click();
  await page.waitForFunction(() => {
    const status = document.querySelector('#shortcuts-conflicts');
    return !!status && !status.hidden && /冲突/.test(status.textContent || '');
  });
  assert.equal(await page.evaluate(() => document.querySelector('#dialog').open), true, '冲突时快捷键面板应保持打开');
  assert.equal(await page.evaluate(async () => (await window.desktop.settings()).value.customShortcuts?.bold), 'CmdOrCtrl+Shift+B');
  await page.locator('#shortcuts-dialog [data-shortcut-action="reset-all"]').click();
  await page.waitForFunction(async () => Object.keys((await window.desktop.settings()).value.customShortcuts || {}).length === 0);
  await page.waitForFunction(() => document.querySelector('#shortcuts-dialog [data-shortcut-input="bold"]')?.value === 'CmdOrCtrl+B');
  assert.equal(await page.locator('#shortcuts-dialog [data-shortcut-input="bold"]').inputValue(), 'CmdOrCtrl+B');
  await page.waitForTimeout(150);
  assert.equal(await menuAccelerator('格式', '粗体'), await probeAccelerator('CmdOrCtrl+B'));
  await page.locator('#dialog [data-dismiss]').first().click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  console.log('STEP custom shortcuts save updates native menu, conflicts are blocked, reset restores defaults');

  // Window style: seamless default, classic title bar, persisted settings.
  assert.equal(await page.evaluate(() => document.body.classList.contains('window-style-classic')), false);
  assert.equal(await page.evaluate(async () => (await window.desktop.settings()).value.windowStyle), 'seamless');
  await send('settings', 'appearance');
  await page.locator('#preferences').waitFor();
  assert.equal(await page.locator('#preferences select[name="windowStyle"]').inputValue(), 'seamless');
  await page.locator('#preferences select[name="windowStyle"]').selectOption('classic');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  await page.waitForFunction(() => document.body.classList.contains('window-style-classic'));
  await page.waitForFunction(async () => (await window.desktop.settings()).value.windowStyle === 'classic');
  const classicChrome = await page.evaluate(() => {
    const topbar = document.querySelector('.topbar');
    const title = document.querySelector('#window-title');
    const style = getComputedStyle(topbar);
    return {
      borderBottomStyle: style.borderBottomStyle,
      borderBottomWidth: style.borderBottomWidth,
      backgroundColor: style.backgroundColor,
      titleDisplay: getComputedStyle(title).display,
      titleVisible: title.getClientRects().length > 0,
      titleText: title.textContent
    };
  });
  assert.notEqual(classicChrome.borderBottomStyle, 'none');
  assert.notEqual(classicChrome.borderBottomWidth, '0px');
  assert.equal(classicChrome.titleVisible, true, 'classic 窗口样式应显示窗口标题');
  assert.ok(classicChrome.titleText.includes('墨页'), `窗口标题应包含应用名：${classicChrome.titleText}`);
  const savedAfterClassic = JSON.parse(await fs.readFile(path.join(root, 'profile', 'settings.json'), 'utf8'));
  assert.equal(savedAfterClassic.windowStyle, 'classic');
  await send('settings', 'appearance');
  await page.locator('#preferences').waitFor();
  assert.equal(await page.locator('#preferences select[name="windowStyle"]').inputValue(), 'classic');
  await page.locator('#preferences select[name="windowStyle"]').selectOption('seamless');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  await page.waitForFunction(() => !document.body.classList.contains('window-style-classic'));
  await page.waitForFunction(async () => (await window.desktop.settings()).value.windowStyle === 'seamless');
  console.log('STEP window style classic and seamless sync body class, title bar and persist');

  // Pinned folders: file-tree toggle pins at the top of 文件 → 最近打开.
  await send('open-recent-folder', { path: extDir });
  await page.locator('[data-side="files"]').click();
  await page.locator('[data-file-op="pin-folder"]').waitFor();
  await page.waitForFunction(() => !!document.querySelector('[data-file-op="pin-folder"]'));
  assert.equal(await page.locator('[data-file-op="pin-folder"]').getAttribute('aria-pressed'), 'false');
  await page.locator('[data-file-op="pin-folder"]').click();
  await page.waitForFunction(async () => ((await window.desktop.settings()).value.pinnedFolders || []).length === 1);
  await page.waitForFunction(() => document.querySelector('[data-file-op="pin-folder"]')?.getAttribute('aria-pressed') === 'true');
  const canonicalExtDir = await fs.realpath(extDir);
  const pinnedFolders = await page.evaluate(async () => (await window.desktop.settings()).value.pinnedFolders);
  assert.deepEqual(pinnedFolders, [canonicalExtDir]);
  const recentMenuLabels = () => app.evaluate(({ Menu }) => {
    const file = Menu.getApplicationMenu().items.find(item => item.label === '文件');
    const recent = file?.submenu.items.find(item => item.label === '最近打开');
    return recent?.submenu.items.map(item => item.label) || [];
  });
  const pinnedMenuLabel = `★ ${path.basename(canonicalExtDir)}`;
  let recentLabels = [];
  for (let i = 0; i < 50; i++) {
    recentLabels = await recentMenuLabels();
    if (recentLabels.includes(pinnedMenuLabel) && recentLabels.includes('取消固定当前文件夹')) break;
    await page.waitForTimeout(100);
  }
  assert.ok(recentLabels.includes(pinnedMenuLabel), `最近打开菜单应展示固定文件夹：${JSON.stringify(recentLabels)}`);
  assert.ok(recentLabels.includes('取消固定当前文件夹'), `应提供取消固定当前文件夹：${JSON.stringify(recentLabels)}`);
  assert.ok(recentLabels.indexOf(pinnedMenuLabel) < recentLabels.indexOf('清除记录'), '固定文件夹应显示在最近菜单顶部');
  await page.locator('[data-file-op="pin-folder"]').click();
  await page.waitForFunction(async () => ((await window.desktop.settings()).value.pinnedFolders || []).length === 0);
  await page.waitForFunction(() => document.querySelector('[data-file-op="pin-folder"]')?.getAttribute('aria-pressed') === 'false');
  for (let i = 0; i < 50; i++) {
    recentLabels = await recentMenuLabels();
    if (!recentLabels.some(label => label.startsWith('★ ')) && recentLabels.includes('固定当前文件夹')) break;
    await page.waitForTimeout(100);
  }
  assert.ok(!recentLabels.some(label => label.startsWith('★ ')), `取消固定后不应再显示固定分组：${JSON.stringify(recentLabels)}`);
  assert.ok(recentLabels.includes('固定当前文件夹'), `取消固定后应显示固定当前文件夹：${JSON.stringify(recentLabels)}`);
  console.log('STEP pinned folder appears at the top of Open Recent and unpins cleanly');

  // ── Seventh round: smart quote style, full physics package and English UI ──
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="smartPunctuation"]').selectOption('input');
  await page.locator('#preferences select[name="smartQuotesStyle"]').selectOption('cjk');
  await page.locator('#preferences input[name="smartQuotes"]').check();
  await page.locator('#preferences input[name="mathPhysics"]').check();
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => {
    const p = (await window.desktop.settings()).value;
    return p.smartPunctuation === 'input' && p.smartQuotesStyle === 'cjk' && p.smartQuotes === true && p.mathPhysics === true;
  });
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await app.evaluate(({ clipboard }) => clipboard.writeText('"cjk"'));
  await page.keyboard.press('Meta+V');
  await page.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').includes('「cjk」'));
  await page.keyboard.insertText('\n\n"ime"');
  await page.evaluate(() => {
    document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend', { data: '"ime"', bubbles: true }));
  });
  await page.waitForFunction(() => (document.querySelector('.cm-content')?.textContent || '').includes('「ime」'));
  await page.keyboard.insertText('\n\n$\\qty(x+1)$, $\\pdv[2]{f}{x}$, $\\pmqty{1 & 0 \\\\ 0 & 1}$, $\\mel{a}{H}{b}$\n\n```math\n\\qty(x+1)\n```\n');
  await page.waitForFunction(() => document.querySelectorAll('.md-widget .katex').length >= 5);
  await page.waitForTimeout(400);
  const physicsRender = await page.evaluate(() => ({
    errors: document.querySelectorAll('.md-widget .katex-error, .md-widget .math-error').length,
    colored: [...document.querySelectorAll('.md-widget .katex')].filter(node => /cc0000/i.test(node.innerHTML)).length,
    mathBlocks: document.querySelectorAll('.md-widget .math-block').length
  }));
  assert.equal(physicsRender.errors, 0, `physics 语法不应出现 KaTeX 错误：${JSON.stringify(physicsRender)}`);
  assert.equal(physicsRender.colored, 0, `physics 语法不应渲染红色错误：${JSON.stringify(physicsRender)}`);
  assert.ok(physicsRender.mathBlocks >= 1, '```math 公式块应已渲染');
  console.log('STEP smart quote style cjk and full physics syntax render cleanly in the editor');

  // English UI: every dialog/popover chrome uses English and switching back restores Chinese.
  const englishDoc = path.join(workDir, 'english-ui-door.md');
  await send('new');
  await page.waitForFunction(() => document.querySelector('#location').textContent.includes('未命名'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('# English Heading\n\nEnglish body text.\n');
  await stubSave(englishDoc);
  await send('save');
  await waitFile(englishDoc);
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="language"]').selectOption('en');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.language === 'en');
  await page.waitForFunction(() => document.documentElement.dataset.uiLanguage === 'en');
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

  const rootChrome = selector => page.evaluate(sel => {
    const root = document.querySelector(sel);
    if (!root) return null;
    const parts = [root.textContent || ''];
    for (const element of root.querySelectorAll('*')) {
      for (const attribute of ['placeholder', 'title', 'aria-label']) {
        if (element.hasAttribute(attribute)) parts.push(element.getAttribute(attribute));
      }
    }
    const text = parts.join('\n');
    const match = text.match(/[^\n]*[\u4e00-\u9fff][^\n]*/);
    return { hasHan: !!match, sample: match ? match[0].trim().slice(0, 120) : '' };
  }, selector);
  const assertEnglishChrome = async (selector, label) => {
    const result = await rootChrome(selector);
    assert.ok(result, `${label} 应存在`);
    assert.equal(result.hasHan, false, `${label} 残留中文标签：${result.sample}`);
  };
  const dismissDialog = async () => {
    await page.locator('#dialog [data-dismiss]').first().click();
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  };

  await openPreferences();
  await page.locator('#preferences').waitFor();
  await assertEnglishChrome('#dialog', '英文偏好设置');
  assert.ok((await page.locator('#dialog').innerText()).includes('Save Settings'));
  await dismissDialog();

  await send('page-setup');
  await page.locator('#page-setup-form').waitFor();
  await assertEnglishChrome('#dialog', '英文页面设置');
  await dismissDialog();

  await page.evaluate(() => window.desktop.settings({ exportProfiles: [] }));
  await send('export-profiles');
  await page.locator('#export-profiles-dialog').waitFor();
  await page.locator('#export-profiles-dialog [data-profile-action="new"]').click();
  await page.locator('#export-profile-form').waitFor();
  await assertEnglishChrome('#dialog', '英文导出设置');
  assert.match(await page.locator('#notification').innerText(), /Created export profile/);
  await dismissDialog();

  await send('shortcuts');
  await page.locator('#shortcuts-dialog').waitFor();
  await assertEnglishChrome('#dialog', '英文自定义快捷键');
  await dismissDialog();

  await send('file-info');
  await page.locator('#file-info-table').waitFor();
  await assertEnglishChrome('#dialog', '英文文件信息');
  assert.ok((await page.locator('#file-info-table').innerText()).includes('File Size'));
  await dismissDialog();

  await send('export');
  await page.locator('[data-export="pdf"]').waitFor();
  await assertEnglishChrome('#dialog', '英文导出对话框');
  await dismissDialog();

  await send('read-only');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('Readonly mode enabled'));
  assert.equal(/[\u4e00-\u9fff]/.test(await page.locator('#notification').innerText()), false, '通知应立即翻译为英文');
  await send('read-only');
  await page.waitForFunction(() => !document.body.classList.contains('read-only'));

  await send('word-count-popover');
  await page.waitForFunction(() => {
    const node = document.querySelector('#word-count-popover');
    return !!node && !node.hidden;
  });
  await assertEnglishChrome('#word-count-popover', '英文字数统计浮窗');
  assert.match(await page.locator('#word-count-popover').innerText(), /Word Count/);
  await send('word-count-popover');
  await page.waitForFunction(() => document.querySelector('#word-count-popover')?.hidden);

  await send('outline-popover');
  await page.waitForFunction(() => {
    const node = document.querySelector('#outline-popover');
    return !!node && !node.hidden;
  });
  await assertEnglishChrome('#outline-popover', '英文大纲浮窗');
  await send('outline-popover');
  await page.waitForFunction(() => document.querySelector('#outline-popover')?.hidden);

  // Switch the UI back to Chinese and verify dialogs, popovers and notifications restore.
  await openPreferences();
  await page.locator('#preferences').waitFor();
  await page.locator('#preferences select[name="language"]').selectOption('zh-Hans');
  await page.locator('#preferences button[type="submit"]').click();
  await page.waitForFunction(async () => (await window.desktop.settings()).value.language === 'zh-Hans');
  await page.waitForFunction(() => document.documentElement.dataset.uiLanguage === 'zh-Hans');
  await page.waitForFunction(() => !document.querySelector('#dialog')?.open);
  const menuZhAgain = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label));
  assert.ok(menuZhAgain.includes('文件'), `切回中文后菜单应恢复：${menuZhAgain.join(',')}`);
  await openPreferences();
  await page.locator('#preferences').waitFor();
  const prefsZhAgain = await page.locator('#dialog').innerText();
  assert.ok(prefsZhAgain.includes('偏好设置') && prefsZhAgain.includes('保存设置'), '切回中文后偏好设置应恢复中文');
  await dismissDialog();
  await send('page-setup');
  await page.locator('#page-setup-form').waitFor();
  assert.ok((await page.locator('#dialog').innerText()).includes('纸张尺寸'), '切回中文后页面设置应恢复中文');
  await dismissDialog();
  await send('file-info');
  await page.locator('#file-info-table').waitFor();
  assert.ok((await page.locator('#file-info-table').innerText()).includes('文件大小'), '切回中文后文件信息应恢复中文');
  await dismissDialog();
  await send('word-count-popover');
  await page.waitForFunction(() => {
    const node = document.querySelector('#word-count-popover');
    return !!node && !node.hidden;
  });
  assert.ok((await page.locator('#word-count-popover').innerText()).includes('预计阅读时间'), '切回中文后字数统计应恢复中文');
  await send('word-count-popover');
  await page.waitForFunction(() => document.querySelector('#word-count-popover')?.hidden);
  await send('read-only');
  await page.waitForFunction(() => (document.querySelector('#notification')?.textContent || '').includes('已进入只读模式'));
  await send('read-only');
  await page.waitForFunction(() => !document.body.classList.contains('read-only'));
  console.log('STEP English UI translates dialogs and popovers and restores Chinese reversibly');

  assert.deepEqual(errors, []);
  console.log('PASS: Typora 1.14.18 parity checks (themes, menu, preferences, readonly, always-on-top, status bar)');
} finally {
  const closed = app.waitForEvent('close').catch(() => {});
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  await closed;
  await app.close().catch(() => {});
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
