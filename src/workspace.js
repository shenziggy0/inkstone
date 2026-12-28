import { icon } from './icons.js';
import { escapeHTML } from './markdown.js';
import landscape from './ink-lake.webp';
import brandLogo from '../docs/assets/logo-256.png';

const button = (command, label, glyph) => `<button type="button" class="icon-button" data-command="${command}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;
const sideTabs = [['outline', '大纲', 'outline'], ['files', '文件', 'folder'], ['articles', '文章', 'articles'], ['search', '搜索', 'search']];
const formatGroups = [
  [['heading-1', '一级标题', 'h1'], ['heading-2', '二级标题', 'h2']],
  [['bold', '粗体', 'bold'], ['italic', '斜体', 'italic'], ['strike', '删除线', 'strike'], ['inline-code', '行内代码', 'code']],
  [['link', '插入链接', 'link'], ['table', '插入表格', 'table'], ['code', '插入代码块', 'braces'], ['math', '插入公式', 'math'], ['diagram', '插入图表', 'diagram'], ['image', '插入图片', 'image']]
];

export function workspaceHTML(native, modKey) {
  return `<header class="topbar">
    <div class="window-tools">
      <button class="app-menu-button" data-command="app-menu" aria-label="菜单" title="菜单">菜单</button>
      <div class="brand"><img class="brand-mark" src="${brandLogo}" width="34" height="34" alt="" draggable="false"><span class="brand-name">墨页</span><span class="brand-latin" lang="en">Inkstone</span></div>
      <span class="window-title" id="window-title" aria-hidden="true"></span>
      <div class="library-actions"><button type="button" class="library-toggle" data-command="sidebar" aria-label="切换侧边栏" title="切换侧边栏">${icon('panel')}<span>文稿库</span></button></div>
    </div>
    <div class="document-location">${icon('file')}<span id="location">未命名.md</span>${native ? button('favorite','收藏文稿','star') : ''}</div>
    <div class="top-actions">
      ${native ? `<button class="desk-launcher" data-command="desk" title="写作台">${icon('desk')}<span>写作台</span></button>` : ''}
      <button type="button" class="palette-launcher" aria-label="搜索命令或文件" data-command="quick-open" aria-haspopup="dialog" title="搜索命令或文件">${icon('search')}<span>搜索命令或文件</span><kbd aria-hidden="true">${native && modKey === '⌘' ? '⇧⌘O' : modKey + 'P'}</kbd></button>
      <div class="glass-group document-tools">
        <div class="file-actions">${button('new', '新建文档', 'compose')}${button('open', '打开文档', 'open')}</div>
        <div class="editor-actions">${button('find', '查找与替换', 'find')}${button('source', '切换源码模式', 'code')}<button type="button" class="icon-button save-button" data-command="save" title="保存文档" aria-label="保存文档">${icon('save')}${icon('check')}</button></div>
      </div>
      <button class="export-button" data-command="export" aria-label="导出" title="导出文档">${icon('arrow')}<span>导出</span></button>
      <div class="inspector-action">${button('inspect', '文稿信息与大纲', 'inspect')}</div>
      <div class="settings-action">${button('settings', '偏好设置', 'settings')}</div>
      <div class="overflow-action">${button('toolbar-menu', '更多操作', 'more')}</div>
    </div>
  </header>
  <div class="workspace">
    <div class="sidebar-scrim" data-sidebar-dismiss aria-hidden="true"></div>
    <section class="welcome-actions" id="welcome-actions" aria-label="开始写作" hidden>
      <div class="desk-actions">
        <button data-command="welcome-new">${icon('plus')}写第一篇<kbd aria-hidden="true">${modKey}N</kbd></button>
        <button data-command="welcome-open">${icon('open')}打开文稿<kbd aria-hidden="true">${modKey}O</kbd></button>
      </div>
    </section>
    <aside class="sidebar" id="writing-sidebar" aria-label="文稿库">
      <div class="library-heading"><h2>文稿库</h2>${native ? button('desk','写作台与草稿箱','desk') : ''}${button('quick-open', '命令面板', 'command')}<button class="icon-button drawer-close" data-sidebar-dismiss aria-label="关闭文稿库">${icon('close')}</button></div>
      <div class="sidebar-tabs" role="tablist" aria-label="浏览文稿库">${sideTabs.map(([id, label, glyph]) => `<button role="tab" id="side-${id}" data-side="${id}" aria-selected="${id === 'outline'}" tabindex="${id === 'outline' ? 0 : -1}" aria-controls="side-content" aria-label="${label}" title="${label}">${icon(glyph)}<span>${label}</span></button>`).join('')}</div>
      <section class="open-documents" aria-label="已打开文档"><div class="open-documents-heading">已打开文档</div><div id="open-documents" role="list" aria-label="已打开文档列表"></div></section>
      <div class="sidebar-context"><span id="side-title">文档结构</span>${button('folder', '打开文件夹', 'folder')}</div>
      <label class="filter-label" hidden><span class="sr-only">筛选文件</span><input id="file-filter" placeholder="筛选文件…" type="search"></label>
      <div id="side-content" role="tabpanel" aria-labelledby="side-outline"></div>
      <div class="sidebar-footer"><button data-command="help">${icon('help')}使用说明${icon('out')}</button><span>${native ? '本地工作空间' : '浏览器预览'}</span></div>
    </aside>
    <div class="sidebar-resizer" id="sidebar-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="writing-sidebar" aria-label="调整侧边栏宽度" aria-valuemin="180" aria-valuemax="480"></div>
    <main class="main-pane" aria-label="写作区">
      <div class="tabbar"><div id="document-tabs" role="tablist" aria-label="打开的文档"></div>${button('new-tab', '新建标签', 'plus')}${button('document-menu', '文档操作', 'more')}</div>
      <div class="formatbar" role="toolbar" aria-label="排版工具"><div class="format-tools">${formatGroups.map(group => group.map(args => button(...args)).join('')).join('<span class="divider" aria-hidden="true"></span>')}</div><span id="mode-label">即时渲染</span></div>
      <div id="editor-host"></div>
      <div id="notification" class="milk-glass" role="alert" hidden></div>
      <footer class="statusbar"><div class="document-status"><span id="save-status" role="status">就绪</span><span id="breadcrumb" class="status-breadcrumb"></span></div><div class="reading-controls"><span id="selection-status"></span><span id="position">行 1，列 1</span><span id="statistics" ${native ? 'role="button" tabindex="0" data-command="writing-stats" title="写作统计与每日目标"' : ''}><span id="word-count"></span> 字词 · <span id="char-count"></span> 字符</span><span id="encoding"></span><div class="status-actions">${button('focus', '专注模式', 'focus')}${button('theme', '切换主题', 'theme')}</div><button class="restore-tools icon-button" data-command="expand-tools" aria-label="展开写作工具" title="展开写作工具">${icon('more')}</button></div></footer>
      <div id="word-count-popover" class="status-popover word-count-popover" role="dialog" aria-label="字数统计" hidden></div>
      <div id="outline-popover" class="status-popover outline-popover" role="dialog" aria-label="大纲" hidden></div>
      <div id="selection-tools" class="selection-tools milk-glass" role="toolbar" aria-label="选区操作" hidden>
        <button type="button" data-command="bold" data-selection-format>粗体</button>
        <button type="button" data-command="selection-link" data-selection-format>链接</button>
        <button type="button" data-command="heading-1" data-selection-format>标题</button>
        <button type="button" data-command="table" data-selection-format>表格</button>
        <button type="button" data-command="image" data-selection-format>图片</button>
        ${native ? '<button type="button" data-command="assistant">AI 助手</button><button type="button" data-command="writing-note-add">留个续写提示</button><button type="button" data-command="copy-selection-image">复制为图片</button>' : ''}
      </div>
    </main>
    <aside id="inspector" aria-label="文稿信息" hidden>
      <div class="inspector-heading"><h2>文稿信息</h2>${native ? button('heading-search','跨文稿搜索标题','search') : ''}${button('inspect','关闭文稿信息','close')}</div>
      <div class="inspector-body"></div>
    </aside>
    <nav class="desk-index" aria-label="本篇目录">
      <h2>${icon('outline')}本篇目录</h2>
      <div id="desk-outline"></div>
      <img class="desk-landscape" src="${landscape}" alt="" draggable="false">
    </nav>
  </div>
  <div id="context-menu" class="context-menu milk-glass" role="menu" hidden></div>
  <dialog id="dialog" class="milk-glass" aria-labelledby="dialog-title"><div id="dialog-content"></div></dialog>
  <article class="print-document prose write-surface" id="print-document"></article>`;
}

export function installSheetDrag(dialog) {
  let drag = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  dialog.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !event.target.closest('.sheet-grabber')) return;
    // Catch a returning sheet at its current position, even during a rapid re-grab.
    const offset = new DOMMatrix(getComputedStyle(dialog).transform).m42;
    drag = { id: event.pointerId, start: event.clientY, time: event.timeStamp, offset };
    dialog.style.setProperty('--sheet-drag', `${offset}px`);
    dialog.setPointerCapture(event.pointerId);
    dialog.classList.add('sheet-dragging');
  });
  dialog.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) dialog.style.setProperty('--sheet-drag', `${Math.max(0, drag.offset + event.clientY - drag.start)}px`);
  });
  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    const distance = event.clientY - drag.start;
    const velocity = distance / Math.max(1, event.timeStamp - drag.time);
    drag = null;
    dialog.classList.remove('sheet-dragging');
    if (event.type === 'pointerup' && (distance > Math.min(100, dialog.offsetHeight / 4) || (distance > 32 && velocity > .55))) dialog.close();
    else {
      if (!reduced.matches) dialog.classList.add('sheet-return');
      dialog.style.removeProperty('--sheet-drag');
    }
  }
  const reset = () => dialog.classList.remove('sheet-return');
  dialog.addEventListener('transitionend', event => {
    if (event.target === dialog && event.propertyName === 'transform') reset();
  });
  dialog.addEventListener('close', reset);
  dialog.addEventListener('pointercancel', finish);
  dialog.addEventListener('pointerup', finish);
  dialog.addEventListener('lostpointercapture', finish);
}

export function toolbarMenuHTML(sourceMode, native) {
  const commands = [...(native ? [['desk','写作台与草稿箱','desk'],['resources','图片与引用','resources']] : []), ['inspect','文稿信息与大纲','inspect'], ['open', '打开文档', 'open'], ['find', '查找与替换', 'find'], ['source', sourceMode ? '返回排版视图' : '查看 Markdown 源码', 'code'], ['save', '保存文档', 'save'], ['quick-open', '命令面板', 'command'], ['document-menu', '文档操作', 'file'], ['settings', '偏好设置', 'settings']];
  return `<div class="menu-list action-list">${commands.map(([cmd, label, glyph]) => `<button data-menu-command="${cmd}">${icon(glyph)}<span>${label}</span>${icon('chevron')}</button>`).join('')}</div>`;
}

// Preferences mirror Typora 1.14.18's seven pages (Files, Editor, Image,
// Markdown, Export, Appearance, General). The sidebar jumps between the
// sections; every control stays in the same form, so one Save applies all.
export function preferencesHTML(prefs, themes, native) {
  const toggle = (key, label, hint = '') => `<label class="setting-row"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" role="switch" name="${key}" ${prefs[key] ? 'checked' : ''}></label>`;
  const toggles = pairs => pairs.map(([key, label, hint]) => toggle(key, label, hint)).join('');
  const pick = (key, label, options) => `<label class="setting-row">${label}<select name="${key}">${options.map(([value, text]) => `<option value="${escapeHTML(String(value))}" ${String(prefs[key]) === String(value) ? 'selected' : ''}>${escapeHTML(text)}</option>`).join('')}</select></label>`;
  const numeric = (key, label, min, max, step = 1, suffix = '') => `<label class="setting-row">${label}<span class="setting-number"><input name="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${prefs[key]}" required>${suffix}</span></label>`;
  const group = (name, rows) => `<fieldset><legend>${name}</legend><div class="setting-list">${typeof rows === 'string' ? rows : rows.filter(Boolean).join('')}</div></fieldset>`;
  const section = (id, name, glyph, body) => `<section class="preferences-section" data-pref-section="${id}"><h3>${icon(glyph)}${name}</h3>${body}</section>`;

  const filePage = section('files', '文件', 'folder',
    group('启动与文件', [
      pick('onLaunch', '启动选项', [['new-file', '打开新文件'], ['restore-folder', '重新打开上次使用的目录'], ['restore-all', '重新打开上次使用的文件和目录'], ['custom-folder', '打开指定目录']]),
      pick('defaultExtension', '默认文件类型 / 扩展名', [
        ['md', 'Markdown (.md)'], ['markdown', 'Markdown (.markdown)'], ['mmd', 'MultiMarkdown (.mmd)'],
        ['mdown', 'Markdown (.mdown)'], ['mkd', 'Markdown (.mkd)'], ['mdwn', 'Markdown (.mdwn)'],
        ['mdtxt', 'Markdown (.mdtxt)'], ['mdtext', 'Markdown (.mdtext)'], ['rmarkdown', 'R Markdown (.rmarkdown)'],
        ['rmd', 'R Markdown (.rmd)'], ['apib', 'API Blueprint (.apib)'], ['qmd', 'Quarto (.qmd)'],
        ['mdx', 'MDX (.mdx)'], ['txt', '纯文本 (.txt)'], ['text', '纯文本 (.text)']
      ]),
      pick('fileTreeFilter', '文件树 / 文件库', [['supported', '支持的文件（Markdown 和纯文本）'], ['markdown', '仅 Markdown 文件'], ['custom', '自定义规则']]),
      `<label class="setting-row setting-textarea">自定义规则<span><textarea name="fileTreePatterns" rows="2" placeholder="每行一条，如 *.csv 或 !**/draft-*.md">${escapeHTML((prefs.fileTreePatterns || []).join('\n'))}</textarea></span></label>`,
      `<label class="setting-row">指定启动目录<input name="launchFolder" type="text" value="${escapeHTML(prefs.launchFolder || '')}" placeholder="启动选项为“打开指定目录”时使用"></label>`,
      pick('dropBehavior', '拖入文件 / 文件夹时', [['open', '在墨页中打开'], ['insert-link', '插入文件链接'], ['import', '导入文件']]),
      toggles([['saveWithoutAsking', '切换文件时自动保存对上个文件的更改'], ['recordRecent', '记录历史文件和文件夹'], ['showHiddenFiles', '显示隐藏的文件夹 / 文件'], ['autoSave', '自动保存已命名的文件'], ['restoreSession', '启动时恢复上次的工作区']])
    ]) +
    (native ? group('草稿与恢复', toggles([['keepDrafts', '退出时保留未命名草稿', '下次从写作台的草稿箱打开']])) : '') +
    group('图片根目录', `<details class="setting-path"><summary>默认图片根目录</summary><div><input id="pref-image-root" name="imageRoot" aria-label="默认图片根目录" value="${escapeHTML(prefs.imageRoot || '')}" placeholder="使用文档中的图片根目录"><button type="button" data-pick-image-root>选择文件夹…</button></div></details>`));

  const editorPage = section('editor', '编辑器', 'type',
    group('缩进与配对', [
      pick('indentSize', '默认缩进', [['2', '2 个空格'], ['4', '4 个空格'], ['8', '8 个空格']]),
      toggle('prettyIndentation', '对齐缩进')
    ]) +
    group('自动配对与补全', toggles([
      ['autoPairBrackets', '自动配对括号和引号'], ['autoPairMarkdown', '自动配对 Markdown 语法'], ['emojiAutocomplete', '启用 Emoji 自动补全', '输入 :smile: 时触发']
    ])) +
    group('即时渲染', toggles([['showSourceOnFocus', '显示当前块元素的 Markdown 源码', '包括标题等块元素；关闭时点击即进入排版态编辑']])) +
    group('默认复制行为', toggles([['copyMarkdownByDefault', '复制纯文本时复制 Markdown 源码'], ['copyWholeLine', '没有选区时复制或剪切光标所在的整行']])) +
    group('打字机模式', toggles([['typewriterCenter', '打字机模式下始终让光标位于屏幕中间']]) + toggles([['focus', '专注模式'], ['typewriter', '打字机模式'], ['spellcheck', '拼写检查'], ['spellCheckWhileTyping', '键入时检查拼写'], ['paragraphMoves', '段落拖动', '在相邻普通段落间移动正文']])));

  const imagePage = section('image', '图片', 'image',
    group('插入图片时', [
      pick('imageInsertAction', '插入动作', [['none', '无特殊操作'], ['current', '复制图片到当前文件夹（./）'], ['assets', '复制图片到 ./assets 文件夹'], ['document-assets', '复制图片到 ./${filename}.assets 文件夹'], ['custom', '复制到指定路径'], ['upload', '上传图片']]),
      `<label class="setting-row">自定义复制文件夹<input name="imageCustomFolder" type="text" value="${escapeHTML(prefs.imageCustomFolder || '')}" placeholder="相对文档的路径，支持 ${'${filename}'}"></label>`,
      toggles([['applyLocalImages', '对本地位置的图片应用上述规则'], ['applyOnlineImages', '对网络位置的图片应用上述规则'], ['autoUploadYaml', '允许根据 YAML 设置自动上传图片']])
    ]) +
    group('图片语法偏好', toggles([['imageRelativePath', '优先使用相对路径'], ['imageDotSlash', '为相对路径添加 ./'], ['imageEscapeURL', '插入时自动转义图片 URL']])) +
    group('图片质量与上传', [
      pick('imageQuality', '图片质量', [['medium', '中等'], ['high', '高'], ['best', '极高']]),
      pick('imageUploader', '上传服务', [['none', '无'], ['picgo', 'PicGo'], ['piclist', 'PicList'], ['custom', '自定义命令']]),
      `<label class="setting-row">PicGo / PicList 路径<input name="picgoPath" type="text" value="${escapeHTML(prefs.picgoPath || '')}" placeholder="可执行文件路径"></label>`,
      `<label class="setting-row">自定义上传命令<input name="imageUploadCommand" type="text" value="${escapeHTML(prefs.imageUploadCommand || '')}" placeholder="命令输出图片 URL，{file} 代表图片路径"></label>`,
      ...(native ? toggles([['pasteWebP', '粘贴图片时压缩为 WebP'], ['imageByDocument', '新图片名称加上文稿名']]) : [])
    ]));

  const markdownPage = section('markdown', 'Markdown', 'code',
    group('Markdown 扩展语法', toggles([
      ['autoLinks', '自动识别链接', '例：https://typora.io'], ['inlineMath', '内联公式', '例：$\\LaTeX$'],
      ['subscript', '下标', '例：H~2~O'], ['superscript', '上标', '例：X^2^'], ['highlight', '高亮', '例：==key=='],
      ['alertBlock', 'GitHub 风格警示块'], ['diagrams', '图表', 'Sequence、Flowchart 和 Mermaid']
    ])) +
    group('智能标点', [
      pick('smartPunctuation', '转换方式', [['off', '不转换'], ['input', '输入时转换'], ['render', '渲染时转换']]),
      pick('smartQuotesStyle', '智能引号样式', [['curly', '弯引号（“ ” ‘ ’）'], ['guillemet', '法式引号（« » ‹ ›）'], ['german', '德式引号（„ “ ‚ ‘）'], ['cjk', '直角引号（「 」 『 』）'], ['angle', '书名号（《 》 〈 〉）']]),
      toggles([['smartQuotes', '智能引号'], ['smartDashes', '智能破折号'], ['remapPunctuation', '解析 Markdown 时允许并转换 Unicode 标点']])
    ]) +
    group('空格与换行', toggles([
      ['preserveSingleLineBreak', '保留单行换行'], ['indentFirstLine', '首行缩进'], ['visibleBreak', '显示 <br/>'],
      ['insertFinalNewLine', '保存时在文末添加空行']
    ]) + pick('defaultLineEnding', '新文件默认换行符', [['lf', 'Unix (LF)'], ['crlf', 'Windows (CRLF)']])) +
    group('代码围栏', toggles([['codeLineNumbers', '显示行号'], ['codeAutoWrap', '代码块自动换行'], ['codeShiftTabIndent', '使用 Shift+Tab 自动调整所选代码缩进']])) +
    group('公式', toggles([
      ['mathBrackets', 'LaTeX 公式分隔符 \\( \\) \\[ \\]'], ['mathCodeBlock', 'Code Block Math （```math 代码块）'],
      ['mathPhysics', '启用 physics 包'], ['mathLegacyInline', '使用旧版行内公式解析（兼容模式）'],
      ['mathNumbering', '自动添加公式编号'], ['headingNumbering', '标题自动编号']
    ])));

  const exportPage = section('export', '导出', 'arrow',
    (native ? group('导出配置', '<button type="button" class="setting-row assistant-entry" data-menu-command="export-profiles">管理导出配置…</button>') : '') +
    group('导出位置', [
      pick('defaultExportFolder', '默认导出文件夹', [['auto', '自动'], ['current', '和原文件同一目录下'], ['custom', '自定义']]),
      `<label class="setting-row">自定义导出文件夹<input name="exportFolder" type="text" value="${escapeHTML(prefs.exportFolder || '')}" placeholder="绝对路径"></label>`,
      pick('afterExport', '导出后', [['none', '无'], ['open-location', '打开导出文件所在目录'], ['open-file', '打开导出文件']]),
      `<label class="setting-row">Pandoc 路径<input name="pandocPath" type="text" value="${escapeHTML(prefs.pandocPath || '')}" placeholder="自动检测"></label>`
    ]));

  const appearancePage = section('appearance', '外观', 'appearance',
    `<div class="font-sample" aria-label="内置主题和字体预览"><strong>湖上手记</strong><span>沿着湖岸慢慢走，远处的山渐渐清晰。</span></div>` +
    group('主题', [
      pick('theme', '主题', themes),
      pick('themeDark', '深色模式主题', [['dark', '深色'], ...themes.filter(([value]) => value !== 'system')]),
      toggle('useSeparateDarkTheme', '在深色模式下使用独立的主题')
    ]) +
    group('界面与布局', [
      pick('windowStyle', '窗口样式', [['seamless', '一体化无边框'], ['classic', '经典标题栏']]),
      pick('uiMode', '布局', [['typora', '简洁写作'], ['workbench', '完整工作台']]),
      pick('editorFont', '正文字体', [['system', '系统默认'], ['serif', '宋体 / 衬线体']]),
      pick('toolbarStyle', '工具栏', [['standard', '标准'], ['minimal', '精简']]),
      pick('fontSizeMode', '字体大小', [['auto', '自动（推荐）'], ['custom', '自定义']]),
      numeric('fontSize', '正文字号', 12, 30, 1, 'px'),
      numeric('lineWidth', '正文宽度', 560, 1100, 20, 'px'),
      toggle('showFormatbar', '排版工具栏', '仅在完整工作台中显示')
    ]) +
    group('显示', toggles([['alwaysShowWordCount', '总是显示字数统计'], ['showEditorToolbar', '显示编辑器工具栏'], ['statusBarVisible', '显示状态栏'], ['readOnly', '只读模式'], ['alwaysOnTop', '保持窗口在最前端']])));

  const generalPage = section('general', '通用', 'settings',
    group('语言', [pick('language', '语言', [['system', '跟随系统'], ['zh-Hans', '简体中文'], ['en', 'English']])]) +
    group('退出', toggles([['quitOnLastWindowClosed', '所有窗口被关闭后自动退出']])) +
    (native ? group('快捷键', '<button type="button" class="setting-row assistant-entry" data-menu-command="shortcuts">自定义快捷键…</button>') : '') +
    (native ? group('写作功能', '<button type="button" class="setting-row assistant-entry" data-menu-command="assistant-settings">配置 AI 写作助手</button>') : '') +
    `<p class="dialog-description">订阅、许可证与在线更新属于 Typora 的付费服务，本应用不包含这些入口。主题、偏好与文稿均保存在本地。</p>`);

  const pages = [
    ['appearance', '外观'], ['files', '文件'], ['editor', '编辑器'], ['image', '图片'],
    ['markdown', 'Markdown'], ['export', '导出'], ['general', '通用']
  ];
  return `<form id="preferences"><div class="preferences-layout">
    <nav class="preferences-nav" aria-label="设置分类">${pages.map(([id, label], i) => `<button type="button" data-pref-page="${id}" class="${i === 0 ? 'selected' : ''}">${escapeHTML(label)}</button>`).join('')}</nav>
    <div class="preferences-scroll">${appearancePage}${filePage}${editorPage}${imagePage}${markdownPage}${exportPage}${generalPage}</div>
  </div><div class="dialog-actions"><button type="button" data-menu-command="themes-folder">打开主题文件夹</button><button class="primary" type="submit">保存设置</button></div></form>`;
}

// Preview changes on a sample, leaving the manuscript and app settings alone
// until the user saves. Custom sheets load only after they are selected.
export function previewPreferences(form) {
  const sample = form.querySelector('.font-sample');
  const update = () => {
    const {theme, editorFont, fontSize} = form.elements;
    const value = theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' : theme.value;
    sample.hidden = value.startsWith('custom:') || value.startsWith('builtin:');
    sample.dataset.preview = value;
    sample.style.fontFamily = editorFont.value === 'serif' ? 'var(--font-display)' : 'var(--font-body)';
    if (fontSize.validity.valid) sample.style.fontSize = fontSize.value + 'px';
  };
  form.addEventListener('input',update);
  update();
}
