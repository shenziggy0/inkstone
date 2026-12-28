// Chrome-level language switching for the English UI. The dictionary is shared
// with the main process through electron/i18n.mjs. Translation walks only
// application chrome (toolbar, sidebar, status bar, dialogs, preferences) so
// the manuscript and rendered Markdown widgets are never rewritten.
import { UI_EN } from '../electron/i18n.mjs';

const EXTRA_EN = {
  '字词 ·': 'words ·',
  '未命名.md': 'Untitled.md',
  '行': 'lines',
  '列': 'columns',
  '字': 'characters',
  '偏好设置': 'Preferences',
  '导出文档': 'Export Document',
  '写作从这里开始': 'Getting Started',
  '保存历史': 'Save History',
  '插入表情': 'Insert Emoji',
  '图片预览': 'Image Preview',
  '更多操作': 'More Actions',
  '最近打开': 'Open Recent',
  '标签操作': 'Tab Actions',
  '版本对比': 'Compare Versions',
  '资源与引用': 'Resources & References',
  '文件已在编辑器外修改': 'File Changed Outside Editor',
  '文件已被删除': 'File Deleted',
  '新建文件…': 'New File…',
  '新建文件夹…': 'New Folder…',
  '重命名…': 'Rename…',
  '复制路径': 'Copy Path',
  '移到废纸篓': 'Move to Trash',
  '刷新文件树': 'Refresh File Tree',
  '放弃更改': 'Discard Changes',
  '不保存': 'Don\'t Save',
  '覆盖': 'Overwrite',
  '确认': 'Confirm',
  '删除': 'Delete',
  '重命名': 'Rename',
  '取消': 'Cancel',
  '确定': 'OK',
  '关闭': 'Close',
  '保存': 'Save',
  '打开': 'Open',
  '导出': 'Export',
  '每行一条，如 *.csv 或 !**/draft-*.md': 'One pattern per line, e.g. *.csv or !**/draft-*.md',
  '启动选项为“打开指定目录”时使用': 'Used when startup option is "Open custom folder"',
  '可执行文件路径': 'Path to executable',
  '命令输出图片 URL，{file} 代表图片路径': 'Command prints the image URL; {file} is the image path',
  '绝对路径': 'Absolute path',
  '自动检测': 'Auto detect',
  '使用文档中的图片根目录': 'Use the image root from the document',
  '相对文档的路径': 'Path relative to the document',
  '无法读取拖入文件的路径。': 'Cannot read the dropped file path.'
};
const EN_FORWARD = { ...UI_EN, ...EXTRA_EN };
const ZH_REVERSE = {};
for (const [zh, en] of Object.entries(EN_FORWARD)) {
  if (!(en in ZH_REVERSE)) ZH_REVERSE[en] = zh;
}

const PATTERNS_FORWARD = [
  [/^行 (\d+)，列 (\d+)$/, 'Ln $1, Col $2'],
  [/^已选 (\d+) 字$/, '$1 characters selected'],
  [/^第 (\d+) 页，共 (\d+) 页$/, 'Page $1 of $2'],
  [/^(\d+) 行 · 不含空格 (\d+) 字符 · 约 (\d+) 分钟阅读$/, '$1 lines · $2 characters without spaces · about $3 min read'],
  [/^(\d+) 字$/, '$1 words'],
  [/^(\d+) 字符$/, '$1 characters'],
  [/^约 (\d+) 分钟$/, 'about $1 min'],
  [/^(\d+) 分钟$/, '$1 min'],
  [/^(\d+) 字节（([\d.]+) KB）$/, '$1 bytes ($2 KB)'],
  [/^(\d+) 字节$/, '$1 bytes'],
  [/^已保存 (\d+) 篇文档$/, 'Saved $1 documents'],
  [/^包含 (\d+) 篇未命名草稿$/, 'Includes $1 untitled drafts'],
  [/^(\d+) 篇未保存$/, '$1 not saved'],
  [/^已恢复 (\d+) 篇未保存文档，请检查并另存为。$/, 'Recovered $1 unsaved documents; check and save them.'],
  [/^已恢复上次的文件夹“(.+)”。$/, 'Restored last folder “$1”.'],
  [/^启动失败：(.*)$/, 'Startup failed: $1'],
  [/^记录写作进度失败。(.*)$/, 'Failed to record writing progress. $1'],
  [/^续写提示的位置还未保存：(.*)$/, 'The continuation note position was not saved: $1'],
  [/^找不到锚点“(.+)”。$/, 'Anchor “$1” not found.'],
  [/^已新建“(.+)”。$/, 'Created “$1”.'],
  [/^已新建文件夹“(.+)”。$/, 'Created folder “$1”.'],
  [/^已移到废纸篓。$/, 'Moved to Trash.'],
  [/^已移到回收站。$/, 'Moved to Trash.'],
  [/^已移到(.+)。$/, 'Moved to $1.'],
  [/^已重新加载磁盘版本。本地内容已另存为：(.+)$/, 'Reloaded disk version. Local content was saved as: $1'],
  [/^“(.+)”已在磁盘上更新，已自动重新加载。$/, '“$1” was updated on disk and reloaded automatically.'],
  [/^已保留本地内容。下一次保存“(.+)”会覆盖磁盘版本，被覆盖的磁盘版本已写入保存历史。$/, 'Kept local content. The next save of “$1” will overwrite the disk version; the overwritten version was added to Save History.'],
  [/^已以 (.+) 重新打开。本地内容已另存为：(.+)$/, 'Reopened with $1. Local content was saved as: $2'],
  [/^已以 (.+) 重新打开$/, 'Reopened with $1'],
  [/^已创建副本：(.+)$/, 'Created copy: $1'],
  [/^已移动到：(.+)$/, 'Moved to: $1'],
  [/^已新建导出配置：(.+)$/, 'Created export profile: $1'],
  [/^已复制导出配置：(.+)$/, 'Duplicated export profile: $1'],
  [/^已删除导出配置：(.+)$/, 'Deleted export profile: $1'],
  [/^已保存导出配置：(.+)$/, 'Saved export profile: $1'],
  [/^已保存 PDF 预设：(.+)$/, 'Saved PDF preset: $1'],
  [/^已删除 PDF 预设：(.+)$/, 'Deleted PDF preset: $1'],
  [/^图片缩放已设为 (\d+)%$/, 'Image zoom set to $1%'],
  [/^已插入脚注 \[\^(\d+)\] 并在文末补全定义$/, 'Inserted footnote [^$1] and completed its definition at the end'],
  [/^已导出至：(.+)$/, 'Exported to: $1'],
  [/^已导出：(.+)$/, 'Exported: $1'],
  [/^已上传 (\d+) 张图片$/, 'Uploaded $1 images'],
  [/^(移动|复制)了 (\d+) 张图片$/, (match, action, count) => `${action === '移动' ? 'Moved' : 'Copied'} ${count} images`],
  [/^有 (\d+) 张图片无法处理$/, '$1 images could not be processed'],
  [/^已打开文稿所在文件夹：(.+)$/, 'Opened document folder: $1'],
  [/^已合并 (\d+) 篇文档$/, 'Merged $1 documents'],
  [/^自定义规则格式不正确：(.*)$/, 'Invalid custom pattern: $1'],
  [/^复制失败，点击复制可重试。(.*)$/, 'Copy failed; click Copy to retry. $1'],
  [/^切换到 (.+)$/, (match, name) => `Switch to ${translateString(name, 'en', [])}`],
  [/^表头第 (\d+) 列$/, 'Header column $1'],
  [/^删除第 (\d+) 列$/, 'Delete column $1'],
  [/^第 (\d+) 列对齐$/, 'Column $1 alignment'],
  [/^第 (\d+) 行第 (\d+) 列$/, 'Row $1, Column $2'],
  [/^第 (\d+) 行$/, 'Row $1'],
  [/^删除第 (\d+) 行$/, 'Delete row $1'],
  [/^自定义 · (.+)$/, 'Custom · $1'],
  [/^导出配置 (\d+)$/, 'Export Profile $1'],
  [/^(.+) 快捷键$/, (match, label) => `${translateString(label, 'en', [])} shortcut`],
  [/^(\d+) (篇文稿|个文件)，显示 (\d+) 行匹配(（结果已截断）)?$/, (match, files, kind, lines, truncated) => `${files} ${kind === '篇文稿' ? 'documents' : 'files'}, ${lines} matching lines${truncated ? ' (truncated)' : ''}`],
  [/^（跳过 (\d+) 个超过 5 MB 的文件）$/, '(skipped $1 files over 5 MB)'],
  [/^（跳过 (\d+) 行未完成的正则匹配）$/, '(skipped $1 incomplete regex lines)'],
  [/^磁盘上的“(.+)”已被其他程序删除。可以另存为新的文件，或保留为未保存的文档继续编辑。$/, 'The file “$1” on disk was deleted by another program. Save it as a new file or keep it as an unsaved document to continue editing.'],
  [/^磁盘上的“(.+)”已发生变化。重新加载会读取磁盘版本，当前的未保存内容会另存为恢复副本（不会自动删除）；保留本地内容后，下一次保存会覆盖磁盘版本，磁盘版本会先写入保存历史。$/, 'The file “$1” on disk changed. Reloading reads the disk version and saves current unsaved content as a recovery copy (not deleted automatically); keeping local content means the next save overwrites the disk version after the disk version is recorded in Save History.'],
  [/^“(.+)”有未保存的修改。重新加载会读取磁盘上的内容，当前本地内容会另存为恢复副本。$/, '“$1” has unsaved changes. Reloading reads content from disk; current local content will be saved as a recovery copy.'],
  [/^保存“(.+)”的更改？$/, 'Save changes to “$1”?'],
  [/^将“(.+)”移到(废纸篓|回收站)？$/, 'Move “$1” to Trash?'],
  [/^“(.+)”有未保存的修改，仍要移到(废纸篓|回收站)？$/, '“$1” has unsaved changes. Move to Trash anyway?'],
  [/^用系统默认程序打开“(.+)”？$/, 'Open “$1” with the default application?'],
  [/^已检测到 (.+)，全部格式可用。$/, 'Detected $1; all formats available.'],
  [/^已打开$/, 'Open'],
  [/^已打开 · (.+)$/, (match, detail) => `Open · ${translateString(detail, 'en', [])}`],
  [/^最近打开 · (.+)$/, 'Recent · $1'],
  [/^快捷键格式无效：(.*)$/, 'Invalid shortcut format: $1'],
  [/^快捷键冲突：(.*) 使用了相同的快捷键。$/, 'Shortcut conflict: $1 uses the same shortcut.'],
  [/^已显示 (\d+) \/ (\d+) 条$/, 'Showing $1 / $2 items'],
  [/^图片根目录已设为：(.+)$/, 'Image root set to: $1'],
  [/^已打开当前文稿所在目录$/, 'Opened the current document folder']
];
const PATTERNS_REVERSE = [
  [/^Ln (\d+), Col (\d+)$/, '行 $1，列 $2'],
  [/^(\d+) characters selected$/, '已选 $1 字'],
  [/^Page (\d+) of (\d+)$/, '第 $1 页，共 $2 页'],
  [/^(\d+) lines · (\d+) characters without spaces · about (\d+) min read$/, '$1 行 · 不含空格 $2 字符 · 约 $3 分钟阅读'],
  [/^(\d+) words$/, '$1 字'],
  [/^(\d+) characters$/, '$1 字符'],
  [/^about (\d+) min$/, '约 $1 分钟'],
  [/^(\d+) min$/, '$1 分钟'],
  [/^(\d+) bytes \(([\d.]+) KB\)$/, '$1 字节（$2 KB）'],
  [/^(\d+) bytes$/, '$1 字节'],
  [/^Saved (\d+) documents$/, '已保存 $1 篇文档'],
  [/^Includes (\d+) untitled drafts$/, '包含 $1 篇未命名草稿'],
  [/^(\d+) not saved$/, '$1 篇未保存'],
  [/^Recovered (\d+) unsaved documents; check and save them\.$/, '已恢复 $1 篇未保存文档，请检查并另存为。'],
  [/^Restored last folder “(.+)”\.$/, '已恢复上次的文件夹“$1”。'],
  [/^Startup failed: (.*)$/, '启动失败：$1'],
  [/^Failed to record writing progress\. (.*)$/, '记录写作进度失败。$1'],
  [/^The continuation note position was not saved: (.*)$/, '续写提示的位置还未保存：$1'],
  [/^Anchor “(.+)” not found\.$/, '找不到锚点“$1”。'],
  [/^Created “(.+)”\.$/, '已新建“$1”。'],
  [/^Created folder “(.+)”\.$/, '已新建文件夹“$1”。'],
  [/^Moved to Trash\.$/, '已移到废纸篓。'],
  [/^Moved to (.+)\.$/, '已移到$1。'],
  [/^Reloaded disk version\. Local content was saved as: (.+)$/, '已重新加载磁盘版本。本地内容已另存为：$1'],
  [/^“(.+)” was updated on disk and reloaded automatically\.$/, '“$1”已在磁盘上更新，已自动重新加载。'],
  [/^Kept local content\. The next save of “(.+)” will overwrite the disk version; the overwritten version was added to Save History\.$/, '已保留本地内容。下一次保存“$1”会覆盖磁盘版本，被覆盖的磁盘版本已写入保存历史。'],
  [/^Reopened with (.+)\. Local content was saved as: (.+)$/, '已以 $1 重新打开。本地内容已另存为：$2'],
  [/^Reopened with (.+)$/, '已以 $1 重新打开'],
  [/^Created copy: (.+)$/, '已创建副本：$1'],
  [/^Moved to: (.+)$/, '已移动到：$1'],
  [/^Created export profile: (.+)$/, '已新建导出配置：$1'],
  [/^Duplicated export profile: (.+)$/, '已复制导出配置：$1'],
  [/^Deleted export profile: (.+)$/, '已删除导出配置：$1'],
  [/^Saved export profile: (.+)$/, '已保存导出配置：$1'],
  [/^Saved PDF preset: (.+)$/, '已保存 PDF 预设：$1'],
  [/^Deleted PDF preset: (.+)$/, '已删除 PDF 预设：$1'],
  [/^Image zoom set to (\d+)%$/, '图片缩放已设为 $1%'],
  [/^Inserted footnote \[\^(\d+)\] and completed its definition at the end$/, '已插入脚注 [^$1] 并在文末补全定义'],
  [/^Exported to: (.+)$/, '已导出至：$1'],
  [/^Exported: (.+)$/, '已导出：$1'],
  [/^Uploaded (\d+) images$/, '已上传 $1 张图片'],
  [/^Moved (\d+) images$/, '移动了 $1 张图片'],
  [/^Copied (\d+) images$/, '复制了 $1 张图片'],
  [/^(\d+) images could not be processed$/, '有 $1 张图片无法处理'],
  [/^Opened document folder: (.+)$/, '已打开文稿所在文件夹：$1'],
  [/^Merged (\d+) documents$/, '已合并 $1 篇文档'],
  [/^Invalid custom pattern: (.*)$/, '自定义规则格式不正确：$1'],
  [/^Copy failed; click Copy to retry\. (.*)$/, '复制失败，点击复制可重试。$1'],
  [/^Switch to (.+)$/, (match, name) => `切换到 ${translateString(name, 'zh-Hans', [])}`],
  [/^Header column (\d+)$/, '表头第 $1 列'],
  [/^Delete column (\d+)$/, '删除第 $1 列'],
  [/^Column (\d+) alignment$/, '第 $1 列对齐'],
  [/^Row (\d+), Column (\d+)$/, '第 $1 行第 $2 列'],
  [/^Row (\d+)$/, '第 $1 行'],
  [/^Delete row (\d+)$/, '删除第 $1 行'],
  [/^Custom · (.+)$/, '自定义 · $1'],
  [/^Export Profile (\d+)$/, '导出配置 $1'],
  [/^(.+) shortcut$/, (match, label) => `${translateString(label, 'zh-Hans', [])} 快捷键`],
  [/^(\d+) (documents|files), (\d+) matching lines( \(truncated\))?$/, (match, files, kind, lines, truncated) => `${files} ${kind === 'documents' ? '篇文稿' : '个文件'}，显示 ${lines} 行匹配${truncated ? '（结果已截断）' : ''}`],
  [/^\(skipped (\d+) files over 5 MB\)$/, '（跳过 $1 个超过 5 MB 的文件）'],
  [/^\(skipped (\d+) incomplete regex lines\)$/, '（跳过 $1 行未完成的正则匹配）'],
  [/^The file “(.+)” on disk was deleted by another program\. Save it as a new file or keep it as an unsaved document to continue editing\.$/, '磁盘上的“$1”已被其他程序删除。可以另存为新的文件，或保留为未保存的文档继续编辑。'],
  [/^The file “(.+)” on disk changed\. Reloading reads the disk version and saves current unsaved content as a recovery copy \(not deleted automatically\); keeping local content means the next save overwrites the disk version after the disk version is recorded in Save History\.$/, '磁盘上的“$1”已发生变化。重新加载会读取磁盘版本，当前的未保存内容会另存为恢复副本（不会自动删除）；保留本地内容后，下一次保存会覆盖磁盘版本，磁盘版本会先写入保存历史。'],
  [/^“(.+)” has unsaved changes\. Reloading reads content from disk; current local content will be saved as a recovery copy\.$/, '“$1”有未保存的修改。重新加载会读取磁盘上的内容，当前本地内容会另存为恢复副本。'],
  [/^Save changes to “(.+)”?$/, '保存“$1”的更改？'],
  [/^Move “(.+)” to Trash\?$/, '将“$1”移到废纸篓？'],
  [/^“(.+)” has unsaved changes\. Move to Trash anyway\?$/, '“$1”有未保存的修改，仍要移到废纸篓？'],
  [/^Open “(.+)” with the default application\?$/, '用系统默认程序打开“$1”？'],
  [/^Detected (.+); all formats available\.$/, '已检测到 $1，全部格式可用。'],
  [/^Open$/, '已打开'],
  [/^Open · (.+)$/, (match, detail) => `已打开 · ${translateString(detail, 'zh-Hans', [])}`],
  [/^Recent · (.+)$/, '最近打开 · $1'],
  [/^Invalid shortcut format: (.*)$/, '快捷键格式无效：$1'],
  [/^Shortcut conflict: (.*) uses the same shortcut\.$/, '快捷键冲突：$1 使用了相同的快捷键。'],
  [/^Showing (\d+) \/ (\d+) items$/, '已显示 $1 / $2 条'],
  [/^Image root set to: (.+)$/, '图片根目录已设为：$1'],
  [/^Opened the current document folder$/, '已打开当前文稿所在目录']
];

const SKIP_SELECTOR = '#editor-host, .cm-editor, #print-document, .md-widget, .prose, script, style, .cm-tooltip, svg, .lightbox-image';
const ATTRIBUTES = ['title', 'aria-label', 'placeholder'];

let currentLanguage = 'zh-Hans';
let observer = null;
let scheduled = false;

function translateString(text, language, patterns) {
  if (typeof text !== 'string' || !text.trim()) return text;
  const trimmed = text.trim();
  const map = language === 'en' ? EN_FORWARD : ZH_REVERSE;
  const hit = map[trimmed];
  if (hit !== undefined) return text.replace(trimmed, () => hit);
  for (const [regex, replacement] of patterns) {
    if (!regex.test(trimmed)) continue;
    const next = trimmed.replace(regex, replacement);
    if (next !== trimmed) return text.replace(trimmed, () => next);
  }
  return text;
}

export function translateText(text, language = currentLanguage) {
  const patterns = language === 'en' ? PATTERNS_FORWARD : PATTERNS_REVERSE;
  const translated = translateString(text, language, patterns);
  if (translated !== text) return translated;
  if (typeof text !== 'string') return text;
  const separator = language === 'en' ? '，' : ', ';
  if (!text.includes(separator)) return text;
  const parts = text.split(separator);
  const mapped = parts.map(part => translateString(part, language, patterns));
  if (mapped.some((part, index) => part !== parts[index])) return mapped.join(language === 'en' ? ', ' : '，');
  return text;
}

function translateTree(root, language) {
  if (!root) return;
  const patterns = language === 'en' ? PATTERNS_FORWARD : PATTERNS_REVERSE;
  const visit = node => {
    if (node.nodeType === Node.TEXT_NODE) {
      const next = translateString(node.nodeValue, language, patterns);
      if (next !== node.nodeValue) node.nodeValue = next;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node !== root && node.matches?.(SKIP_SELECTOR)) return;
    for (const attribute of ATTRIBUTES) {
      if (!node.hasAttribute?.(attribute)) continue;
      const value = node.getAttribute(attribute);
      const next = translateString(value, language, patterns);
      if (next !== value) node.setAttribute(attribute, next);
    }
    // Translate a textarea's own UI attributes (title / aria-label / placeholder),
    // but never rewrite its child text, which is user-entered document data.
    if (node.tagName === 'TEXTAREA') return;
    for (const child of node.childNodes) visit(child);
  };
  visit(root);
  if (root === document.body) {
    document.title = language === 'en'
      ? document.title.replace(/ — 墨页$/, ' — Inkstone')
      : document.title.replace(/ — Inkstone$/, ' — 墨页');
  }
}

export function translateDom(root = document.body) {
  if (!root || currentLanguage !== 'en') return;
  translateTree(root, 'en');
}

function scheduleTranslate() {
  if (scheduled || currentLanguage !== 'en') return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    if (currentLanguage !== 'en') return;
    translateTree(document.body, 'en');
  });
}

function startObserver() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(mutations => {
    if (currentLanguage !== 'en') return;
    for (const mutation of mutations) {
      const target = mutation.target;
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      if (element?.closest?.('#editor-host, .cm-editor, .md-widget, #print-document')) continue;
      scheduleTranslate();
      return;
    }
  });
  observer.observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTRIBUTES
  });
}

/** Apply the effective UI language ('zh-Hans' | 'en') to the document chrome. */
export function applyUiLanguage(language) {
  const next = language === 'en' ? 'en' : 'zh-Hans';
  const changed = next !== currentLanguage;
  currentLanguage = next;
  document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
  document.documentElement.dataset.uiLanguage = next;
  if (next === 'en') {
    translateTree(document.body, 'en');
    startObserver();
  } else {
    observer?.disconnect();
    observer = null;
    if (changed) translateTree(document.body, 'zh-Hans');
  }
  return next;
}

export function activeUiLanguage() { return currentLanguage; }
