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

export function preferencesHTML(prefs, themes, native) {
  const switches = pairs => pairs.map(([key, label, hint]) => `<label class="setting-row"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" role="switch" name="${key}" ${prefs[key] ? 'checked' : ''}></label>`).join('');
  const group = (name, glyph, rows) => `<fieldset><legend>${icon(glyph)}${name}</legend><div class="setting-list">${rows}</div></fieldset>`;
  return `<form id="preferences"><div class="preferences-scroll">
    ${group('外观', 'appearance', `<div class="font-sample" aria-label="内置主题和字体预览"><strong>湖上手记</strong><span>沿着湖岸慢慢走，远处的山渐渐清晰。</span></div><label class="setting-row">主题<select name="theme">${themes.map(([value, label]) => `<option value="${escapeHTML(value)}" ${prefs.theme === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</select></label>
      <label class="setting-row">布局<select name="uiMode"><option value="typora" ${prefs.uiMode !== 'workbench' ? 'selected' : ''}>简洁写作</option><option value="workbench" ${prefs.uiMode === 'workbench' ? 'selected' : ''}>完整工作台</option></select></label>
      <label class="setting-row">正文字体<select name="editorFont"><option value="system">系统默认</option><option value="serif" ${prefs.editorFont === 'serif' ? 'selected' : ''}>宋体 / 衬线体</option></select></label>
      <label class="setting-row">工具栏<select name="toolbarStyle"><option value="standard">标准</option><option value="minimal" ${prefs.toolbarStyle === 'minimal' ? 'selected' : ''}>精简</option></select></label>
      <label class="setting-row">正文字号<span class="setting-number"><input name="fontSize" type="number" min="12" max="30" value="${prefs.fontSize}" required>px</span></label>
      <label class="setting-row">正文宽度<span class="setting-number"><input name="lineWidth" type="number" min="560" max="1100" step="20" value="${prefs.lineWidth}" required>px</span></label>`)}
    ${group('写作', 'type', switches([['focus', '专注模式'], ['typewriter', '打字机模式'], ['paragraphMoves', '段落拖动', '在相邻普通段落间移动正文'], ['showFormatbar', '排版工具栏', '仅在完整工作台中显示'], ['spellcheck', '拼写检查'], ['headingNumbering', '标题自动编号'], ['mathNumbering', '公式自动编号']]))}
    ${native ? group('写作助手', 'assistant', '<button type="button" class="setting-row assistant-entry" data-menu-command="assistant-settings">配置 AI 写作助手</button>') : ''}
    ${native ? group('草稿与图片', 'image', switches([['keepDrafts','退出时保留未命名草稿','下次从写作台的草稿箱打开'],['pasteWebP','粘贴图片时压缩为 WebP'],['imageByDocument','新图片名称加上文稿名']])) : ''}
    ${group('文件', 'folder', switches([['autoSave', '自动保存已命名的文件'], ['restoreSession', '启动时恢复上次的工作区']]) + `<details class="setting-path"><summary>默认图片根目录</summary><div><input id="pref-image-root" name="imageRoot" aria-label="默认图片根目录" value="${escapeHTML(prefs.imageRoot || '')}" placeholder="使用文档中的图片根目录"><button type="button" data-pick-image-root>选择文件夹…</button></div></details>`)}
  </div><div class="dialog-actions"><button type="button" data-menu-command="themes-folder">打开主题文件夹</button><button class="primary" type="submit">保存设置</button></div></form>`;
}

// Preview changes on a sample, leaving the manuscript and app settings alone
// until the user saves. Custom sheets load only after they are selected.
export function previewPreferences(form) {
  const sample = form.querySelector('.font-sample');
  const update = () => {
    const {theme, editorFont, fontSize} = form.elements;
    const value = theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' : theme.value;
    sample.hidden = value.startsWith('custom:');
    sample.dataset.preview = value;
    sample.style.fontFamily = editorFont.value === 'serif' ? 'var(--font-display)' : 'var(--font-body)';
    if (fontSize.validity.valid) sample.style.fontSize = fontSize.value + 'px';
  };
  form.addEventListener('input',update);
  update();
}
