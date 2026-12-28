import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  CUSTOMIZABLE_SHORTCUTS,
  normalizeAccelerator,
  normalizeCustomShortcuts,
  resolveMenuAccelerators,
  detectShortcutConflicts
} = require('../electron/shortcuts.cjs');

test('customizable shortcut list covers the high-frequency commands', () => {
  assert.ok(CUSTOMIZABLE_SHORTCUTS.length >= 25);
  const ids = new Set(CUSTOMIZABLE_SHORTCUTS.map(entry => entry.id));
  assert.equal(ids.size, CUSTOMIZABLE_SHORTCUTS.length, '命令 id 不得重复');
  for (const id of [
    'new', 'new-tab', 'new-window', 'open', 'folder', 'folder-search', 'quick-open', 'save', 'save-as',
    'close', 'rename', 'export', 'settings', 'undo', 'redo', 'find', 'replace', 'source', 'sidebar',
    'panel-outline', 'panel-files', 'focus', 'typewriter', 'bold', 'italic', 'underline', 'link',
    'inline-code', 'strike', 'highlight', 'heading-1', 'heading-6', 'paragraph'
  ]) assert.ok(ids.has(id), `应可自定义 ${id}`);
});

test('normalizeAccelerator validates Electron accelerators and canonicalizes modifiers', () => {
  assert.equal(normalizeAccelerator(''), '');
  assert.equal(normalizeAccelerator('   '), '');
  assert.equal(normalizeAccelerator('cmdorctrl+shift+s'), 'CmdOrCtrl+Shift+S');
  assert.equal(normalizeAccelerator('Command+Shift+S'), 'Cmd+Shift+S');
  assert.equal(normalizeAccelerator('Ctrl+Alt+Delete'), 'Ctrl+Alt+Delete');
  assert.equal(normalizeAccelerator('Shift+Ctrl+B'), 'Ctrl+Shift+B');
  assert.equal(normalizeAccelerator('f8'), 'F8');
  assert.equal(normalizeAccelerator('CmdOrCtrl+,'), 'CmdOrCtrl+,');
  assert.equal(normalizeAccelerator('CmdOrCtrl+/'), 'CmdOrCtrl+/');
  assert.equal(normalizeAccelerator('CmdOrCtrl+Shift+Backspace'), 'CmdOrCtrl+Shift+Backspace');
  for (const value of [
    null, undefined, 42, 'Hyper+S', 'CmdOrCtrl+Shift', 'Ctrl+', 'Cmd+S+X', 'CmdOrCtrl+Shift+',
    '123', 'Cmd+Ctrl+Ctrl+S', 'CmdOrCtrl+constructor', 'Cmd+S\u0000'
  ]) assert.equal(normalizeAccelerator(value), null, `${String(value)} 应为非法快捷键`);
});

test('normalizeCustomShortcuts keeps known commands, drops invalid values and preserves unbinding', () => {
  const normalized = normalizeCustomShortcuts({
    bold: 'cmdorctrl+alt+b',
    new: '',
    italic: 'not-a-shortcut',
    unknown: 'Cmd+Q'
  });
  assert.deepEqual(normalized, { bold: 'CmdOrCtrl+Alt+B', new: '' });
  assert.deepEqual(normalizeCustomShortcuts(null), {});
  assert.deepEqual(normalizeCustomShortcuts([]), {});
});

test('resolveMenuAccelerators keeps default menu shortcuts and applies overrides and unbinding', () => {
  const mac = resolveMenuAccelerators({}, true);
  const other = resolveMenuAccelerators({}, false);
  assert.equal(mac.new, 'CmdOrCtrl+N');
  assert.equal(mac['new-tab'], 'Cmd+T');
  assert.equal(mac.folder, undefined);
  assert.equal(mac['quick-open'], 'Cmd+Shift+O');
  assert.equal(other['new-tab'], 'CmdOrCtrl+Alt+N');
  assert.equal(other.folder, 'CmdOrCtrl+Shift+O');
  assert.equal(other['quick-open'], 'CmdOrCtrl+P');
  assert.equal(other['panel-outline'], 'CmdOrCtrl+Shift+1');
  assert.equal(mac['panel-outline'], 'Cmd+Ctrl+1');
  const overridden = resolveMenuAccelerators({ bold: 'Ctrl+Alt+B', new: '' }, false);
  assert.equal(overridden.bold, 'Ctrl+Alt+B');
  assert.equal(overridden.new, undefined);
  assert.equal(overridden.italic, 'CmdOrCtrl+I');
});

test('detectShortcutConflicts reports duplicate menu accelerators, including fixed commands', () => {
  assert.deepEqual(detectShortcutConflicts({}, true), []);
  assert.deepEqual(detectShortcutConflicts({}, false), []);
  const duplicate = detectShortcutConflicts({ bold: 'CmdOrCtrl+I' }, false);
  assert.equal(duplicate.length, 1);
  assert.ok(duplicate[0].commands.includes('bold') && duplicate[0].commands.includes('italic'));
  assert.ok(duplicate[0].labels.includes('粗体') && duplicate[0].labels.includes('斜体'));
  const fixed = detectShortcutConflicts({ bold: 'CmdOrCtrl+Shift+D' }, true);
  assert.equal(fixed.length, 1);
  assert.ok(fixed[0].commands.includes('bold') && fixed[0].commands.includes('delete-word'));
  // CmdOrCtrl and Cmd collide on macOS; on other platforms CmdOrCtrl maps to Ctrl.
  assert.equal(detectShortcutConflicts({ bold: 'Cmd+S' }, true).length, 1);
  assert.equal(detectShortcutConflicts({ bold: 'Ctrl+S' }, false).length, 1);
  assert.equal(detectShortcutConflicts({ bold: '' }, false).length, 0);
});
