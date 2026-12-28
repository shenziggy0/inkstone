// Pure shortcut definitions and validation shared by the menu builder, the
// settings IPC and the renderer's custom-shortcut panel. Every accelerator is
// an Electron menu accelerator string; an empty string means "explicitly
// unbound" while null means "not a valid accelerator".

const MODIFIER_ALIASES = Object.freeze({
  cmdorctrl: 'CmdOrCtrl',
  commandorcontrol: 'CmdOrCtrl',
  commandorctrl: 'CmdOrCtrl',
  cmdorcontrol: 'CmdOrCtrl',
  command: 'Cmd',
  cmd: 'Cmd',
  control: 'Ctrl',
  ctrl: 'Ctrl',
  option: 'Alt',
  alt: 'Alt',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super'
});

const MODIFIER_RANK = Object.freeze({ CmdOrCtrl: 0, Cmd: 1, Ctrl: 2, Alt: 3, Shift: 4, Super: 5 });

const NAMED_KEYS = Object.freeze({
  space: 'Space', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', insert: 'Insert',
  return: 'Return', enter: 'Enter', escape: 'Escape', esc: 'Escape',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End',
  pageup: 'PageUp', pagedown: 'PageDown', plus: 'Plus', backquote: 'Backquote'
});

const CUSTOMIZABLE_SHORTCUTS = Object.freeze([
  { id: 'new', label: '新建文档', group: '文件', defaultMac: 'CmdOrCtrl+N', defaultOther: 'CmdOrCtrl+N' },
  { id: 'new-tab', label: '新建标签', group: '文件', defaultMac: 'Cmd+T', defaultOther: 'CmdOrCtrl+Alt+N' },
  { id: 'new-window', label: '新建窗口', group: '文件', defaultMac: 'CmdOrCtrl+Shift+N', defaultOther: 'CmdOrCtrl+Shift+N' },
  { id: 'open', label: '打开文档', group: '文件', defaultMac: 'CmdOrCtrl+O', defaultOther: 'CmdOrCtrl+O' },
  { id: 'folder', label: '打开文件夹', group: '文件', defaultMac: null, defaultOther: 'CmdOrCtrl+Shift+O' },
  { id: 'folder-search', label: '在文件夹中搜索', group: '文件', defaultMac: 'CmdOrCtrl+Shift+F', defaultOther: 'CmdOrCtrl+Shift+F' },
  { id: 'quick-open', label: '命令面板 / 快速打开', group: '文件', defaultMac: 'Cmd+Shift+O', defaultOther: 'CmdOrCtrl+P' },
  { id: 'save', label: '保存', group: '文件', defaultMac: 'CmdOrCtrl+S', defaultOther: 'CmdOrCtrl+S' },
  { id: 'save-as', label: '另存为', group: '文件', defaultMac: 'CmdOrCtrl+Shift+S', defaultOther: 'CmdOrCtrl+Shift+S' },
  { id: 'close', label: '关闭文档', group: '文件', defaultMac: 'CmdOrCtrl+W', defaultOther: 'CmdOrCtrl+W' },
  { id: 'rename', label: '重命名 / 移动', group: '文件', defaultMac: 'CmdOrCtrl+Shift+R', defaultOther: 'CmdOrCtrl+Shift+R' },
  { id: 'export', label: '导出', group: '文件', defaultMac: 'CmdOrCtrl+Shift+E', defaultOther: 'CmdOrCtrl+Shift+E' },
  { id: 'settings', label: '偏好设置', group: '通用', defaultMac: 'CmdOrCtrl+,', defaultOther: 'CmdOrCtrl+,' },
  { id: 'undo', label: '撤销', group: '编辑', defaultMac: 'CmdOrCtrl+Z', defaultOther: 'CmdOrCtrl+Z' },
  { id: 'redo', label: '重做', group: '编辑', defaultMac: 'CmdOrCtrl+Shift+Z', defaultOther: 'CmdOrCtrl+Shift+Z' },
  { id: 'find', label: '查找与替换', group: '编辑', defaultMac: 'CmdOrCtrl+F', defaultOther: 'CmdOrCtrl+F' },
  { id: 'replace', label: '替换', group: '编辑', defaultMac: 'CmdOrCtrl+H', defaultOther: 'CmdOrCtrl+H' },
  { id: 'source', label: '源码模式', group: '视图', defaultMac: 'CmdOrCtrl+/', defaultOther: 'CmdOrCtrl+/' },
  { id: 'sidebar', label: '切换侧边栏', group: '视图', defaultMac: 'CmdOrCtrl+Shift+L', defaultOther: 'CmdOrCtrl+Shift+L' },
  { id: 'panel-outline', label: '大纲面板', group: '视图', defaultMac: 'Cmd+Ctrl+1', defaultOther: 'CmdOrCtrl+Shift+1' },
  { id: 'panel-files', label: '文件树面板', group: '视图', defaultMac: 'Cmd+Ctrl+2', defaultOther: 'CmdOrCtrl+Shift+2' },
  { id: 'focus', label: '专注模式', group: '视图', defaultMac: 'F8', defaultOther: 'F8' },
  { id: 'typewriter', label: '打字机模式', group: '视图', defaultMac: 'F9', defaultOther: 'F9' },
  { id: 'bold', label: '粗体', group: '格式', defaultMac: 'CmdOrCtrl+B', defaultOther: 'CmdOrCtrl+B' },
  { id: 'italic', label: '斜体', group: '格式', defaultMac: 'CmdOrCtrl+I', defaultOther: 'CmdOrCtrl+I' },
  { id: 'underline', label: '下划线', group: '格式', defaultMac: 'CmdOrCtrl+U', defaultOther: 'CmdOrCtrl+U' },
  { id: 'link', label: '链接', group: '格式', defaultMac: 'CmdOrCtrl+K', defaultOther: 'CmdOrCtrl+K' },
  { id: 'inline-code', label: '行内代码', group: '格式', defaultMac: null, defaultOther: null },
  { id: 'strike', label: '删除线', group: '格式', defaultMac: null, defaultOther: null },
  { id: 'highlight', label: '高亮', group: '格式', defaultMac: null, defaultOther: null },
  { id: 'heading-1', label: '一级标题', group: '段落', defaultMac: 'CmdOrCtrl+1', defaultOther: 'CmdOrCtrl+1' },
  { id: 'heading-2', label: '二级标题', group: '段落', defaultMac: 'CmdOrCtrl+2', defaultOther: 'CmdOrCtrl+2' },
  { id: 'heading-3', label: '三级标题', group: '段落', defaultMac: 'CmdOrCtrl+3', defaultOther: 'CmdOrCtrl+3' },
  { id: 'heading-4', label: '四级标题', group: '段落', defaultMac: 'CmdOrCtrl+4', defaultOther: 'CmdOrCtrl+4' },
  { id: 'heading-5', label: '五级标题', group: '段落', defaultMac: 'CmdOrCtrl+5', defaultOther: 'CmdOrCtrl+5' },
  { id: 'heading-6', label: '六级标题', group: '段落', defaultMac: 'CmdOrCtrl+6', defaultOther: 'CmdOrCtrl+6' },
  { id: 'paragraph', label: '正文', group: '段落', defaultMac: 'CmdOrCtrl+0', defaultOther: 'CmdOrCtrl+0' }
]);

// Menu commands that keep their fixed shortcut. They are included in conflict
// detection so a custom shortcut cannot silently steal a built-in one.
const FIXED_SHORTCUTS = Object.freeze([
  { id: 'quit', label: '退出', group: '应用', defaultMac: 'Cmd+Q', defaultOther: null },
  { id: 'desk', label: '写作台', group: '文件', defaultMac: 'CmdOrCtrl+Shift+Y', defaultOther: 'CmdOrCtrl+Shift+Y' },
  { id: 'reopen-closed', label: '重新打开已关闭文件', group: '文件', defaultMac: 'CmdOrCtrl+Shift+T', defaultOther: 'CmdOrCtrl+Shift+T' },
  { id: 'copy-markdown', label: '复制为 Markdown', group: '编辑', defaultMac: 'CmdOrCtrl+Shift+C', defaultOther: 'CmdOrCtrl+Shift+C' },
  { id: 'paste-plain', label: '粘贴为纯文本', group: '编辑', defaultMac: 'CmdOrCtrl+Shift+V', defaultOther: 'CmdOrCtrl+Shift+V' },
  { id: 'select-line', label: '选择行 / 表格行', group: '编辑', defaultMac: 'CmdOrCtrl+L', defaultOther: 'CmdOrCtrl+L' },
  { id: 'select-scope', label: '选择词 / 样式范围', group: '编辑', defaultMac: 'CmdOrCtrl+E', defaultOther: 'CmdOrCtrl+E' },
  { id: 'delete-word', label: '删除词', group: '编辑', defaultMac: 'CmdOrCtrl+Shift+D', defaultOther: 'CmdOrCtrl+Shift+D' },
  { id: 'delete-line', label: '删除行', group: '编辑', defaultMac: 'CmdOrCtrl+Shift+Backspace', defaultOther: 'CmdOrCtrl+Shift+Backspace' },
  { id: 'jump-top', label: '跳转到顶部', group: '编辑', defaultMac: 'Cmd+Up', defaultOther: 'Ctrl+Home' },
  { id: 'jump-bottom', label: '跳转到底部', group: '编辑', defaultMac: 'Cmd+Down', defaultOther: 'Ctrl+End' },
  { id: 'jump-to-selection', label: '跳转到光标', group: '编辑', defaultMac: 'CmdOrCtrl+J', defaultOther: 'CmdOrCtrl+J' },
  { id: 'jump-line-start', label: '跳转到行首', group: '编辑', defaultMac: 'Cmd+Left', defaultOther: 'Home' },
  { id: 'jump-line-end', label: '跳转到行尾', group: '编辑', defaultMac: 'Cmd+Right', defaultOther: 'End' },
  { id: 'heading-up', label: '提升标题级别', group: '段落', defaultMac: 'CmdOrCtrl+=', defaultOther: 'CmdOrCtrl+=' },
  { id: 'heading-down', label: '降低标题级别', group: '段落', defaultMac: 'CmdOrCtrl+-', defaultOther: 'CmdOrCtrl+-' },
  { id: 'table', label: '插入表格', group: '段落', defaultMac: 'Cmd+Alt+T', defaultOther: 'Ctrl+T' },
  { id: 'code', label: '插入代码块', group: '段落', defaultMac: 'Cmd+Alt+C', defaultOther: 'CmdOrCtrl+Shift+K' },
  { id: 'math', label: '插入公式块', group: '段落', defaultMac: 'Cmd+Alt+B', defaultOther: 'CmdOrCtrl+Shift+M' },
  { id: 'diagram', label: '插入图表', group: '段落', defaultMac: 'CmdOrCtrl+Alt+D', defaultOther: 'CmdOrCtrl+Alt+D' },
  { id: 'quote', label: '引用', group: '段落', defaultMac: 'Cmd+Alt+Q', defaultOther: 'CmdOrCtrl+Shift+Q' },
  { id: 'ordered-list', label: '有序列表', group: '段落', defaultMac: 'Cmd+Alt+O', defaultOther: 'CmdOrCtrl+Shift+[' },
  { id: 'unordered-list', label: '无序列表', group: '段落', defaultMac: 'Cmd+Alt+U', defaultOther: 'CmdOrCtrl+Shift+]' },
  { id: 'indent', label: '增加缩进', group: '段落', defaultMac: 'CmdOrCtrl+]', defaultOther: 'CmdOrCtrl+]' },
  { id: 'outdent', label: '减少缩进', group: '段落', defaultMac: 'CmdOrCtrl+[', defaultOther: 'CmdOrCtrl+[' },
  { id: 'image', label: '插入图片', group: '段落', defaultMac: 'Cmd+Ctrl+I', defaultOther: 'CmdOrCtrl+Shift+I' },
  { id: 'zoom-reset', label: '实际大小', group: '视图', defaultMac: 'CmdOrCtrl+Shift+0', defaultOther: 'CmdOrCtrl+Shift+0' },
  { id: 'zoom-in', label: '放大', group: '视图', defaultMac: 'CmdOrCtrl+Shift+=', defaultOther: 'CmdOrCtrl+Shift+=' },
  { id: 'zoom-out', label: '缩小', group: '视图', defaultMac: 'CmdOrCtrl+Shift+-', defaultOther: 'CmdOrCtrl+Shift+-' },
  { id: 'next-document', label: '下一个文档', group: '窗口', defaultMac: 'Cmd+`', defaultOther: 'Ctrl+Tab' },
  { id: 'previous-document', label: '上一个文档', group: '窗口', defaultMac: 'Ctrl+Shift+Tab', defaultOther: 'Ctrl+Shift+Tab' }
]);

const CUSTOMIZABLE_BY_ID = new Map(CUSTOMIZABLE_SHORTCUTS.map(entry => [entry.id, entry]));
const ALL_SHORTCUTS = [...CUSTOMIZABLE_SHORTCUTS, ...FIXED_SHORTCUTS];
const LABELS = new Map(ALL_SHORTCUTS.map(entry => [entry.id, entry.label]));

function normalizeKeyToken(token) {
  if (!token) return null;
  const lower = token.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(NAMED_KEYS, lower)) return NAMED_KEYS[lower];
  if (/^f(?:[1-9]|1[0-9]|2[0-4])$/i.test(token)) return token.toUpperCase();
  if (token.length === 1 && !/\s/.test(token)) return /[a-z]/i.test(token) ? token.toUpperCase() : token;
  // Allow multi-letter named keys (e.g. Numpad0) only when they are known
  // Electron key names; reject arbitrary words and control characters.
  if (/^numpad[0-9]$/i.test(token)) return token.toUpperCase();
  return null;
}

/**
 * Validate and canonicalize one Electron accelerator. Returns '' for the
 * empty (unbound) value, the canonical accelerator string for a valid input,
 * and null when the input cannot be used as a menu accelerator.
 */
function normalizeAccelerator(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return '';
  if (/[\u0000-\u001f\u007f]/.test(text) || text.length > 80) return null;
  const tokens = text.split('+');
  if (tokens.some(token => !token.trim())) return null;
  const modifiers = [];
  let key = null;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index].trim();
    const modifier = Object.prototype.hasOwnProperty.call(MODIFIER_ALIASES, token.toLowerCase())
      ? MODIFIER_ALIASES[token.toLowerCase()] : null;
    if (modifier) {
      if (modifiers.includes(modifier)) return null;
      modifiers.push(modifier);
      if (index === tokens.length - 1) return null;
      continue;
    }
    if (key !== null) return null;
    key = normalizeKeyToken(token);
    if (key === null) return null;
    if (index !== tokens.length - 1) return null;
  }
  if (!key) return null;
  modifiers.sort((a, b) => MODIFIER_RANK[a] - MODIFIER_RANK[b]);
  return [...modifiers, key].join('+');
}

/**
 * Keep only known customizable commands with valid accelerators. Unknown ids
 * are ignored; an invalid accelerator is rejected by the caller separately
 * (see the settings IPC) and dropped here so the menu/storage stay valid.
 */
function normalizeCustomShortcuts(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
  const result = {};
  for (const [id, value] of Object.entries(map)) {
    if (!CUSTOMIZABLE_BY_ID.has(id)) continue;
    const accelerator = normalizeAccelerator(value);
    if (accelerator === null) continue;
    result[id] = accelerator;
  }
  return result;
}

function defaultAccelerator(entry, isMac) {
  const value = isMac ? entry.defaultMac : entry.defaultOther;
  return value || undefined;
}

/**
 * Effective accelerators for the whole native menu. Overrides with an empty
 * string remove the binding (value undefined); every unspecified command keeps
 * its historical menu accelerator.
 */
function resolveMenuAccelerators(customShortcuts, isMac) {
  const resolved = {};
  for (const entry of ALL_SHORTCUTS) resolved[entry.id] = defaultAccelerator(entry, isMac);
  const overrides = normalizeCustomShortcuts(customShortcuts);
  for (const entry of CUSTOMIZABLE_SHORTCUTS) {
    if (!Object.prototype.hasOwnProperty.call(overrides, entry.id)) continue;
    const value = overrides[entry.id];
    resolved[entry.id] = value === '' ? undefined : value;
  }
  return resolved;
}

const KEY_RANK = Object.freeze({ Cmd: 0, Ctrl: 1, Alt: 2, Shift: 3, Super: 4 });

function platformSignature(accelerator, isMac) {
  const normalized = normalizeAccelerator(accelerator);
  if (!normalized) return null;
  const tokens = normalized.split('+');
  const key = tokens.pop();
  const modifiers = [];
  for (const token of tokens) {
    if (token === 'CmdOrCtrl') modifiers.push(isMac ? 'Cmd' : 'Ctrl');
    else modifiers.push(token);
  }
  const unique = [...new Set(modifiers)].sort((a, b) => (KEY_RANK[a] ?? 9) - (KEY_RANK[b] ?? 9));
  return [...unique, key].join('+');
}

function labelOf(command) {
  return LABELS.get(command) || command;
}

/**
 * Every pair (group) of menu commands that would end up with the same
 * accelerator after applying the custom map. The result is stable in menu
 * order and each entry includes both ids and human-readable labels.
 */
function detectShortcutConflicts(customShortcuts, isMac) {
  const resolved = resolveMenuAccelerators(customShortcuts, isMac);
  const groups = new Map();
  for (const entry of ALL_SHORTCUTS) {
    const accelerator = resolved[entry.id];
    if (!accelerator) continue;
    const signature = platformSignature(accelerator, isMac);
    if (!signature) continue;
    if (!groups.has(signature)) groups.set(signature, []);
    groups.get(signature).push({ command: entry.id, accelerator: normalizeAccelerator(accelerator) || accelerator });
  }
  const conflicts = [];
  for (const entries of groups.values()) {
    if (entries.length < 2) continue;
    conflicts.push({
      accelerator: entries[0].accelerator,
      commands: entries.map(entry => entry.command),
      labels: entries.map(entry => labelOf(entry.command))
    });
  }
  return conflicts;
}

module.exports = {
  CUSTOMIZABLE_SHORTCUTS,
  normalizeAccelerator,
  normalizeCustomShortcuts,
  resolveMenuAccelerators,
  detectShortcutConflicts
};
