import { applyUiLanguage, translateText, translateDom, activeUiLanguage } from './i18n.js';
import './styles.css';
import './workspace.css';
import './writing.css';
import { syncPdfSettings, titleBarMetrics } from './window-preferences.js';
import { installLinkPreview, offerLinkRepair } from './link-tools.js';
import './paragraph.css';
import { documentHref } from './completions.js';
import { installInspector } from './inspector.js';
import { moveParagraph, movedParagraphRange } from './paragraph.js';
import { showDesk, showProgress, rememberView, restoreView, trackWriting } from './desk.js';
import { openResources, preparePastedImage, installImageResize } from './resources.js';
import { workspaceHTML, toolbarMenuHTML, preferencesHTML, previewPreferences, installSheetDrag } from './workspace.js';
import { icon } from './icons.js';
import { ensureMathEngine } from './math-engine.js';
import { createEditor, LIVE_PREVIEW_LIMIT, livePreviewFallbackMessage, setEditorDefaults } from './editor.js';
import { escapeHTML, headings, statistics, draftTitleFromSource, renderMarkdown, renderSelectedMarkdown, renderDiagrams, refreshDiagrams, tableSourceRanges, setMathNumbering, setImageRootSetting, setFrontMatterImageRoot, setRenderPreferences } from './markdown.js';
import { replaceFrontMatterImageRoot } from '../electron/front-matter.mjs';
import { parseTables, serializeTable, setCell, insertRow, removeRow, insertColumn, removeColumn, setAlignment, columnWidthEdit, tableMoveEdit, containerPrefix, tableCellRanges, moveRow, moveColumn } from './table.js';
import { compareLines, renderDiffRows, POSITIONAL_DIFF_NOTE } from './diff.js';
import { parseSections, moveSection } from './outline.js';
import { reindentFenceBody } from './code-indent.js';
import { blockBoundsAt, insertParagraphEdit } from './block-insert.js';
import { insertFootnote } from './footnote-insert.js';
import { zoomImageInText } from './image-zoom.js';
import { cleanMatchedPaste } from './paste-style.js';
import { welcome } from './welcome.js';
import { ensureLanguages } from './highlight.js';
import { splitLinkTarget, headingForAnchor, safeDecode } from './links.js';
import { browserBridge } from './browser.js';
import { styledHTML, unstyledHTML, pngHTML, printHTML } from './export.js';
import { EMOJI } from './emoji.js';

// Exports may start before the first preview completed or from source mode.
function ensureRenderers(source) {
  return Promise.all([ensureLanguages(source), /\$|\\[[(]|```\s*math\b/i.test(source) && ensureMathEngine()]);
}

const native = !!window.desktop;
const bridge = window.desktop || browserBridge();
const documents = new Map();
let activeId, folder, prefs, sideMode = 'outline', sourceMode = false, busy = false;
let bootstrapping = true;
let customThemes = [], selectedHistory = null, customThemeSeq = 0;
let capabilities = { installed: false, version: null, platform: '' }, imageContext = null;
let pendingTable = null, quickFiles = [];
// Folder-wide search state. The query survives a sidebar redraw so results can
// be updated without the input losing focus mid-typing.
let searchState = { query: '', caseSensitive: false, regex: false, includeDrafts: true, results: null, busy: false, seq: 0, error: '', regexError: '' };
let searchTimer = 0;
// Recent documents (menu + palette) and the debounced session snapshot.
let recentFiles = [], lastSessionKey = '', quitting = false;
// The welcome page is an unmodified document: it never prompts to save, and the
// first file opened in its place replaces it instead of adding a second tab.
let welcomeId = null;
// Filled from bootstrap: which title bar the main process draws, and the
// platform-specific name of the deleted-files location.
let titleBarInfo = { overlay: false, heights: { typora: 38, workbench: 64 }, controlsWidth: 0, trashName: '废纸篓' };
let appPlatform = '';
const trashName = () => titleBarInfo.trashName || '废纸篓';
// UI selectors must not resolve into an identically named Markdown element.
const $ = selector => {
  const first = document.querySelector(selector);
  if (!first?.closest('.md-widget')) return first;
  return [...document.querySelectorAll(selector)].find(node => !node.closest('.md-widget')) || null;
};
const modKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
$('#app').innerHTML = workspaceHTML(native, modKey);
installSheetDrag($('#dialog'));
const compactLayout = matchMedia('(max-width: 760px)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const systemDark = matchMedia('(prefers-color-scheme: dark)');
let compactSidebarOpen = false;
let lastToolbarScroll = 0;
let navigationKey = '', draftNumber = 0;
let selectionTimer = 0, selectingWithPointer = false, selectionComposing = false;
let dismissedSelection;
const selectionTools = $('#selection-tools');

const localizeText = text => activeUiLanguage() === 'en' ? translateText(text, 'en') : text;
function refreshNotificationLanguage() {
  const node = $('#notification');
  if (!node?.dataset.sourceText) return;
  const message = node.querySelector('.notification-message');
  if (message) message.textContent = localizeText(node.dataset.sourceText);
  for (const button of node.querySelectorAll('[data-notification-label]')) {
    button.textContent = localizeText(button.dataset.notificationLabel);
  }
}
function notify(message, error = false, exportPath) {
  const node = $('#notification');
  if (notify.exportPath && notify.exportPath !== exportPath) {
    api('exportResultAction', notify.exportPath, 'dismiss').catch(() => {});
  }
  notify.exportPath = native ? exportPath : undefined;
  node.classList.toggle('has-export-actions', !!notify.exportPath);
  node.dataset.sourceText = String(message ?? '');
  const content = document.createElement('span');
  content.className = 'notification-message';
  content.textContent = localizeText(message);
  node.replaceChildren(content);
  node.classList.toggle('error', error); node.hidden = false;
  clearTimeout(notify.timer);
  if (exportPath && native) {
    const actions = document.createElement('div');
    actions.className = 'export-result-actions';
    for (const [action, label] of [['open', '打开文件'], ['reveal', '在文件夹中显示'], ['dismiss', '关闭']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.notificationLabel = label;
      button.textContent = localizeText(label);
      button.addEventListener('click', async () => {
        if (action === 'dismiss') {
          node.hidden = true;
          notify.exportPath = undefined;
          await api('exportResultAction', exportPath, 'dismiss').catch(() => {});
          return;
        }
        try { await api('exportResultAction', exportPath, action); }
        catch (failure) { notify(failure.message, true); }
      });
      actions.append(button);
    }
    node.append(actions);
  } else notify.timer = setTimeout(() => { node.hidden = true; }, error ? 10000 : 4500);
}
async function api(name, ...args) {
  const result = await bridge[name](...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
const current = () => documents.get(activeId);
if (native) {
  installImageResize(current);
  installLinkPreview({ current, api });
}
const cleanWelcome = doc => doc && doc.id === welcomeId && !doc.dirty && !doc.path;
const isUntitledName = name => /^未命名(\.[A-Za-z0-9]+)?$/.test(String(name || ''));
function draftTitle(doc) {
  if (doc.path || !isUntitledName(doc.name)) return doc.name;
  if (doc.titleSource === doc.content) return doc.title;
  const title = draftTitleFromSource(doc.content);
  doc.titleSource = doc.content;
  doc.title = title ? [...title].slice(0, 100).join('') : doc.name;
  return doc.title;
}
function displayName(doc) {
  const title = draftTitle(doc);
  if (doc.path) return title;
  const peers = [...documents.values()].filter(peer => !peer.path && draftTitle(peer) === title);
  if (peers.length > 1) {
    for (const peer of peers) peer.disambiguatedTitle = title;
  }
  return doc.disambiguatedTitle === title ? `${title}（${doc.draftNumber}）` : title;
}
const inspector = installInspector({ current, native, notify, openDocuments, api, flush, documents,
  displayName, focus: focusActiveEditor, notesHTML: writingNotesRows });
let inspectTimer;
function refreshInspector() {
  if ($('#inspector').hidden) return;
  clearTimeout(inspectTimer);
  inspectTimer = setTimeout(inspector.update, 160);
}
function cacheView(doc) {
  if (!native || !doc || cleanWelcome(doc)) return;
  return rememberView(doc, api).catch(error => notify(`记录写作进度失败。${error.message}`, true));
}
function scheduleView(doc) {
  if (!native || cleanWelcome(doc)) return;
  clearTimeout(doc.viewTimer);
  doc.viewTimer = setTimeout(() => cacheView(doc), 800);
}
async function openDesk(command, snapshot) {
  if (!native) return;
  dismissCompactSidebar();
  if (current()) await cacheView(current());
  const data = snapshot || await api('deskOverview');
  if (command === 'writing-stats') {
    showProgress({ days: data.days, goal: prefs.dailyGoal, doc: current(), showDialog, setPreferences, notify });
    return;
  }
  const open = [...documents.values()].filter(doc => !cleanWelcome(doc) && (doc.path || doc.dirty));
  const resume = async row => {
    if (row.active && documents.has(row.id)) activate(row.id, true);
    else {
      const record = row.draft ? await api('resumeDraft', row.id) : await api('openPath', row.path);
      const id = await openDocuments(record);
      if (id) focusActiveEditor(id);
    }
    if (!row.note) return;
    const doc = current();
    await loadWritingNotes(doc);
    if (current() !== doc) return;
    const note = doc.notes?.find(n => n.id === row.note.id);
    const anchor = note && findWritingAnchor(doc.editor.text(), note.anchor);
    if (!anchor) { notify('原文位置已变化，请在大纲中重新定位。'); return; }
    doc.editor.view.dispatch({ selection: { anchor: anchor.from, head: anchor.to }, scrollIntoView: true });
    doc.editor.view.focus();
  };
  showDesk({ data, open, showDialog, displayName, resume, notify }, {drafts:'draft','pending-notes':'note'}[command]);
}

function tabCommands(doc) {
  return [
    ['pin', doc.pinned ? '取消固定标签' : '固定标签'],
    ...(documents.size > 1 ? [['tab-left','标签左移'],['tab-right','标签右移'],['close-others','关闭其他未固定标签']] : []),
    ...(native && doc.path ? [['favorite',doc.favorite ? '取消收藏' : '收藏文稿']] : []),
    ...(native && !doc.path && doc.dirty ? [['park-draft','放入草稿箱']] : []),
    ...(native ? [['resources','图片与引用'],['desk','写作台']] : [])
  ];
}
function orderTabs(rows) {
  const sorted = rows.sort((a,b) => Number(b.pinned) - Number(a.pinned));
  documents.clear();
  for (const doc of sorted) documents.set(doc.id, doc);
  updateChrome(); saveSession();
  $('#document-tabs .active')?.scrollIntoView({ block:'nearest', inline:'nearest' });
}
async function manageTabs(command, id, targetId) {
  const doc = documents.get(id);
  if (!doc) return;
  if (command === 'close-others') {
    for (const other of [...documents.values()]) {
      if (other !== doc && !other.pinned && !await closeDocument(other.id)) break;
    }
    return;
  }
  if (command === 'favorite' && !doc.path) { notify('请先保存文稿再收藏。'); return; }
  if (command === 'favorite' || command === 'pin') {
    const prop = command === 'pin' ? 'pinned' : 'favorite';
    const next = !doc[prop];
    if (doc.path && native) doc.desk = await api('deskFlag', id, prop, next);
    doc[prop] = next;
    if (command === 'favorite') { updateChrome(); return; }
  }
  const rows = [...documents.values()];
  const from = rows.indexOf(doc);
  if (command !== 'pin') {
    const to = targetId ? rows.findIndex(d => d.id === targetId) : from + (command === 'tab-left' ? -1 : 1);
    if (!rows[to] || rows[to].pinned !== doc.pinned) return;
    rows.splice(from,1); rows.splice(to,0,doc);
  }
  orderTabs(rows);
}
const tabStrip = $('#document-tabs');
let draggingTab;
tabStrip.addEventListener('dragstart', event => {
  const tab = event.target.closest('.document-tab');
  if (!tab) return;
  draggingTab = tab.firstElementChild.dataset.document;
  event.dataTransfer.setData('application/x-inkstone-tab', draggingTab);
  event.dataTransfer.effectAllowed = 'move';
});
function clearTabDrop() {
  tabStrip.querySelector('.tab-drop')?.classList.remove('tab-drop');
}
tabStrip.addEventListener('dragover', event => {
  if (!draggingTab) return;
  event.preventDefault(); clearTabDrop();
  event.target.closest('.document-tab')?.classList.add('tab-drop');
});
tabStrip.addEventListener('drop', event => {
  if (!draggingTab) return;
  event.preventDefault();
  const to = event.target.closest('.document-tab')?.firstElementChild.dataset.document;
  clearTabDrop();
  if (to) manageTabs('move', draggingTab, to);
  draggingTab = null;
});
tabStrip.addEventListener('dragend', () => { draggingTab = null; clearTabDrop(); });
tabStrip.addEventListener('contextmenu', event => {
  const id = event.target.closest('.document-tab')?.firstElementChild.dataset.document;
  if (!id) return;
  event.preventDefault();
  showDialog('标签操作', `<div class="menu-list">${tabCommands(documents.get(id)).filter(([cmd]) =>
    ['pin','tab-left','tab-right','close-others','favorite'].includes(cmd)).map(([cmd,label]) =>
    `<button data-tab-action="${cmd}">${label}</button>`).join('')}</div>`);
  for (const button of document.querySelectorAll('#dialog [data-tab-action]')) button.onclick = () => {
    $('#dialog').close();
    runCommand(button.dataset.tabAction, { id });
  };
});
$('#statistics').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); runCommand('writing-stats'); }
});

function refreshSearch() {
  if (!searchState.query.trim()) return;
  scheduleSearch();
}

async function flush(doc = current()) {
  if (!doc) return;
  clearTimeout(doc.timer);
  const proposedName = !doc.path && isUntitledName(doc.name) ? displayName(doc) : undefined;
  const anchors = doc.path ? [...(doc.pendingNoteAnchors?.values() || [])] : undefined;
  await api('updateDocument', doc.id, doc.content, proposedName, anchors);
  if (!doc.path || !doc.dirty) await persistWritingAnchors(doc);

}
function updateChrome() {
  const doc = current(); if (!doc) return;
  const title = displayName(doc);
  const isWelcome = cleanWelcome(doc);
  // Keep the page geometry stable while the example is being edited.
  $('#welcome-actions').hidden = doc.id !== welcomeId || !!doc.path;
  $('.export-button').classList.toggle('secondary', !$('#welcome-actions').hidden);
  const saveButton = $('.save-button');
  saveButton.classList.toggle('saved', !!doc.savedFeedback && !doc.dirty && !doc.error);
  if (doc.saving) saveButton.setAttribute('aria-busy', 'true');
  else saveButton.removeAttribute('aria-busy');
  document.title = `${doc.dirty ? '• ' : ''}${title} — 墨页`;
  // The filename remains visible even when the tab strip is folded away.
  $('#location').textContent = `${doc.dirty ? '• ' : ''}${title}`;
  $('#location').title = doc.path || title;
  const windowTitle = $('#window-title');
  if (windowTitle) windowTitle.textContent = `${doc.dirty ? '• ' : ''}${title} — 墨页`;
  $('#save-status').textContent = doc.error || (doc.dirty ? '有未保存的更改' : doc.path ? '已保存' : isWelcome ? '可编辑示例' : '未保存到文件');
  $('#save-status').classList.toggle('status-error', !!doc.error);
  $('#save-status').dataset.state = doc.error ? 'error' : doc.dirty ? 'dirty' : doc.path ? 'saved' : 'draft';
  // Typing changes the body far more often than it changes a tab. Keep the
  // buttons (and keyboard focus on them) when only the manuscript changed.
  const favorite = $('.topbar [data-command="favorite"]');
  if (favorite) {
    favorite.hidden = !doc.path;
    favorite.setAttribute('aria-pressed', String(!!doc.favorite));
    favorite.title = doc.favorite ? '取消收藏' : '收藏文稿';
  }
  const key = JSON.stringify([activeId, ...[...documents.values()].map(d => [d.id, displayName(d), d.path, d.dirty, d.pinned])]);
  if (key === navigationKey) return;
  navigationKey = key;
  drawOpenDocuments();
  document.body.classList.toggle('many-documents', documents.size > 1);
  renderOutlinePopover();
  const tabs = $('#document-tabs');
  // A close/save may finish after the user has already focused another tab.
  const focusedId = tabs.querySelector('[role="tab"]:focus')?.dataset.document;
  const previous = tabs.querySelector('.document-tab.active');
  const switching = previous && previous.firstElementChild.dataset.document !== activeId;
  const origin = switching && indicatorOrigin(previous);
  tabs.innerHTML = [...documents.values()].map(d => `<div draggable="true" class="document-tab ${d.pinned ? 'pinned' : ''} ${d.id === activeId ? 'active' : ''}"><button role="tab" tabindex="${d.id === activeId ? 0 : -1}" aria-selected="${d.id === activeId}" aria-controls="editor-host" data-document="${d.id}" title="${escapeHTML(d.path || displayName(d))}">${icon(d.pinned ? 'pin' : 'file')}<span>${escapeHTML(displayName(d))}</span>${d.dirty ? '<span class="dirty-mark" aria-label="未保存">●</span>' : ''}</button><button class="close-tab" data-close="${d.id}" aria-label="关闭 ${escapeHTML(displayName(d))}">${icon('close')}</button></div>`).join('');
  if (focusedId && documents.has(focusedId)) tabs.querySelector(`[data-document="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll:true });
  const next = tabs.querySelector('.document-tab.active');
  if (next && switching) {
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    slideIndicator(next, origin);
  }
}

// Move only the selected background. Capture the in-flight offset before
// replacing tabs or changing the active option, so key repeats can retarget.
function indicatorOrigin(node) {
  if (!node || reduceMotion.matches || !node.offsetWidth) return null;
  const matrix = new DOMMatrix(getComputedStyle(node, '::before').transform);
  return { x: node.offsetLeft + matrix.m41, y: node.offsetTop + matrix.m42 };
}
function slideIndicator(node, origin) {
  if (!origin || !node.offsetWidth) return;
  const x = origin.x - node.offsetLeft, y = origin.y - node.offsetTop;
  if (x || y) node.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }],
    { pseudoElement: '::before', duration: 230, easing: 'cubic-bezier(.22,1,.36,1)' });
}

const counts = new Intl.NumberFormat('zh-CN');
function updateCount(node, value) {
  const previous = Number(node.dataset.value);
  if (value === previous) return;
  node.dataset.value = value;
  node.textContent = counts.format(value);
  if (!Number.isFinite(previous) || reduceMotion.matches || prefs.uiMode !== 'workbench') return;
  node.getAnimations().forEach(animation => animation.cancel());
  node.animate([{ transform: `translateY(${value > previous ? 8 : -8}px)`, opacity: .4 }, { transform: 'none', opacity: 1 }],
    { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' });
}

function updateStats() {
  const doc = current(); if (!doc) return;
  const stats = statistics(doc.content);
  doc.statistics = stats;
  updateCount($('#word-count'), stats.words);
  updateCount($('#char-count'), stats.characters);
  $('#statistics').title = `${stats.lines} 行 · 不含空格 ${stats.nonWhitespace} 字符 · 约 ${stats.minutes} 分钟阅读`;
  $('#encoding').textContent = `${doc.encoding || 'UTF-8'}${doc.content.startsWith('\uFEFF') ? ' BOM' : ''} · ${doc.content.includes('\r\n') ? 'CRLF' : 'LF'}`;
  if (!$('#word-count-popover')?.hidden) renderWordCountPopover();
  if (!$('#outline-popover')?.hidden) renderOutlinePopover();
}
function paragraphCount(content) {
  return String(content || '').split(/\r?\n[ \t]*\r?\n/).filter(block => block.trim()).length;
}
function renderWordCountPopover() {
  const node = $('#word-count-popover');
  const doc = current();
  if (!node || !doc) return;
  const stats = doc.statistics || statistics(doc.content);
  const rows = [
    ['字数', stats.words], ['字符数', stats.characters],
    ['词数', stats.words], ['行数', stats.lines],
    ['段落数', paragraphCount(doc.content)], ['预计阅读时间', `${stats.minutes} 分钟`]
  ];
  node.innerHTML = `<h3>字数统计</h3><div class="word-count-grid">${rows.map(([label, value]) => `<div><strong>${escapeHTML(String(value))}</strong>${escapeHTML(label)}</div>`).join('')}</div>`;
  translateDom(node);
}
function renderOutlinePopover() {
  const node = $('#outline-popover');
  const doc = current();
  if (!node || !doc) return;
  const items = headings(doc.content);
  node.innerHTML = `<h3>大纲</h3>${items.length
    ? `<div class="outline-popover-list">${items.map(item => `<button type="button" data-line="${item.line}" style="padding-left:${8 + Math.max(0, item.level - 1) * 12}px">${escapeHTML(item.title)}</button>`).join('')}</div>`
    : '<p class="dialog-description">文稿中还没有标题。</p>'}`;
  translateDom(node);
}
function toggleStatusPopover(which) {
  const target = which === 'outline' ? $('#outline-popover') : $('#word-count-popover');
  const other = which === 'outline' ? $('#word-count-popover') : $('#outline-popover');
  if (!target) return;
  if (other) other.hidden = true;
  const show = target.hidden;
  if (show) {
    if (which === 'outline') renderOutlinePopover(); else renderWordCountPopover();
    const anchor = $('#statistics').getBoundingClientRect();
    target.style.right = `${Math.max(12, Math.round(window.innerWidth - anchor.right))}px`;
  }
  target.hidden = !show;
}
/**
 * The sidebar lists every open document: name, unsaved marker, current item,
 * and a close button that runs the same save prompt as the tabs.
 */
function drawOpenDocuments() {
  const container = $('#open-documents');
  if (!container) return;
  container.innerHTML = [...documents.values()].map(d => `<div class="open-document" role="listitem">
      <button class="open-document-name" data-document="${d.id}" aria-current="${d.id === activeId}" aria-label="切换到 ${escapeHTML(displayName(d))}" title="${escapeHTML(d.path || displayName(d))}">${icon(d.pinned ? 'pin' : 'file')}<span>${escapeHTML(displayName(d))}</span>${d.dirty ? '<span class="dirty-mark" aria-label="未保存">●</span>' : ''}</button>
      <button class="open-document-close" data-close="${d.id}" aria-label="关闭 ${escapeHTML(displayName(d))}">${icon('close')}</button>
    </div>`).join('');
}
function drawSidebar() {
  const container = $('#side-content');
  $('.filter-label').hidden = sideMode !== 'files' && sideMode !== 'articles';
  const sideTitle = { outline: '文档结构', articles: '全部文章', search: '全文搜索', files: folder?.name || '文件工作空间' };
  $('#side-title').textContent = sideTitle[sideMode];
  $('#side-title').title = sideMode === 'files' && folder ? folder.path : sideTitle[sideMode];
  container.setAttribute('aria-labelledby', `side-${sideMode}`);
  for (const tab of document.querySelectorAll('[data-side]')) {
    const selected = tab.dataset.side === sideMode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  if (sideMode === 'articles') {
    const query = $('#file-filter').value.toLowerCase();
    const articles = folder ? flattenFiles(folder.entries) : [];
    const opened = folder ? [...documents.values()].filter(d => !d.path && !cleanWelcome(d)).map(d => ({ name: displayName(d), id: d.id, recent: true })) : [];
    const all = [...opened, ...articles.map(a => ({ ...a, recent: false }))];
    const matches = all.filter(a => !query || a.name.toLowerCase().includes(query));
    container.innerHTML = matches.length
      ? matches.map(a => `<button class="article-item ${a.recent ? 'unsaved' : ''} ${(a.id === activeId || (a.path && a.path === current()?.path)) ? 'current' : ''}" ${a.path ? `data-path="${escapeHTML(a.path)}"` : `data-document="${escapeHTML(a.id)}"`}><strong>${escapeHTML(a.name.replace(/\.(md|markdown|mdown|txt)$/i, ''))}</strong><span>${a.recent ? '未保存的文档' : escapeHTML(a.path.replace(/[\\/][^\\/]*$/, ''))}</span></button>`).join('')
      : '<div class="empty-state"><p>还没有文章</p><small>打开一个文件夹，即可在这里浏览全部 Markdown 文档。</small><button class="primary" data-command="folder">打开文件夹</button></div>';
  } else if (sideMode === 'search') {
    // The panel is only built once, so typing in the search box is not
    // interrupted by the sidebar being redrawn after every result update.
    if (!container.querySelector('#folder-search-input')) {
      container.innerHTML = `<div class="folder-search">
        <label class="filter-label"><span class="sr-only">搜索文档</span><input id="folder-search-input" type="search" placeholder="搜索文档…" autocomplete="off" aria-describedby="folder-search-summary"></label>
        <div class="folder-search-options">
          <label class="checkbox-label"><input type="checkbox" data-search-option="caseSensitive"><span>区分大小写</span></label>
          <label class="checkbox-label"><input type="checkbox" data-search-option="regex"><span>正则</span></label>
          <label class="checkbox-label"><input type="checkbox" data-search-option="includeDrafts"><span>包含本窗口草稿</span></label>
        </div>
        <p class="folder-search-summary" id="folder-search-summary" role="status"></p>
        <button id="literal-search" type="button" hidden>按普通文本搜索</button>
      </div><div class="folder-search-results" id="folder-search-results" role="list"></div>`;
      container.querySelector('#folder-search-input').value = searchState.query;
      for (const box of container.querySelectorAll('[data-search-option]')) box.checked = !!searchState[box.dataset.searchOption];
      container.querySelector('#literal-search').onclick = () => {
        container.querySelector('[data-search-option="regex"]').click();
        container.querySelector('#folder-search-input').focus();
      };
      if (!$('#writing-sidebar').inert) container.querySelector('#folder-search-input').focus();
    }
    drawSearchResults();
  } else if (sideMode === 'outline') {
    const content = current()?.content || '';
    const outline = headings(content);
    const { owners } = parseSections(content);
    container.innerHTML = (outline.length ? outline.map((h, index) => `<button class="outline-item level-${h.level}" data-line="${h.line}" data-section="${owners[index] ?? index}" draggable="true" title="拖动可重排整个章节" style="--indent:${Math.max(0, h.level - 1) * 12}px"><small aria-hidden="true">H${h.level}</small><span>${escapeHTML(h.title)}</span></button>`).join('') : '<div class="empty-state"><p>还没有标题</p><small>输入 # 加空格，为文档建立结构。</small></div>') + writingNotesHTML(current());
  } else {
    const query = $('#file-filter').value.toLowerCase();
    const renderEntries = (entries, depth = 0) => (prefs.reverseFiles ? [...entries].reverse() : entries).map(entry => {
      const path = escapeHTML(entry.path);
      if (entry.children) {
        const children = renderEntries(entry.children || [], depth + 1);
        return `<details open><summary data-tree-path="${path}" data-tree-kind="folder" title="${path}" style="padding-left:${12 + depth * 12}px">${icon('folder')}<span>${escapeHTML(entry.name)}</span></summary>${children}</details>`;
      }
      if (query && !entry.name.toLowerCase().includes(query)) return '';
      const currentFile = entry.path === current()?.path ? ' aria-current="page"' : '';
      return `<button class="file-item" style="padding-left:${12 + depth * 12}px" data-path="${path}" data-tree-path="${path}" data-tree-kind="file" title="${path}"${currentFile}>${icon('file')}<span>${escapeHTML(entry.name)}</span></button>`;
    }).join('');
    // The tree owns the create / rename / trash actions: a small toolbar for the
    // common ones, and a native context menu on every entry.
    const normalizeFolderPath = value => {
      const normalized = String(value || '').replaceAll('\\', '/');
      return appPlatform === 'win32' ? normalized.toLowerCase() : normalized;
    };
    const folderPinned = !!folder && (Array.isArray(prefs.pinnedFolders) ? prefs.pinnedFolders : [])
      .some(entry => normalizeFolderPath(entry) === normalizeFolderPath(folder.path));
    const toolbar = folder ? `<div class="file-tree-toolbar">
      <button data-file-op="new-file" title="新建文件" aria-label="新建文件">${icon('filePlus')}</button>
      <button data-file-op="new-folder" title="新建文件夹" aria-label="新建文件夹">${icon('folderPlus')}</button>
      <button data-command="sort-files" title="反转名称排序" aria-label="反转名称排序" aria-pressed="${!!prefs.reverseFiles}">${icon('sort')}</button>
      <button data-file-op="refresh" title="刷新文件树" aria-label="刷新文件树">${icon('refresh')}</button>
      <button data-file-op="pin-folder" title="${folderPinned ? '取消固定当前文件夹' : '固定当前文件夹'}" aria-label="${folderPinned ? '取消固定当前文件夹' : '固定当前文件夹'}" aria-pressed="${folderPinned}">${icon('pin')}</button>
    </div>` : '';
    container.innerHTML = toolbar + (folder ? renderEntries(folder.entries) || '<div class="empty-state">没有匹配的 Markdown 文件</div>' : '<div class="empty-state"><p>让文件留在自己的位置</p><small>打开一个文件夹，浏览其中的 Markdown 文档。</small><button class="primary" data-command="folder">打开文件夹</button></div>');
  }
  if (!$('#welcome-actions').hidden) {
    const index = $('#desk-outline');
    const outline = headings(current().content);
    const key = JSON.stringify(outline);
    if (index.dataset.outline !== key) {
      const firstRender = !index.dataset.outline;
      index.dataset.outline = key;
      index.innerHTML = outline.map(h => `<button data-line="${h.line}" style="--depth:${h.level - 1}">${escapeHTML(h.title)}</button>`).join('') || '<span>文稿中还没有标题</span>';
      if (firstRender && !reduceMotion.matches) {
        [...index.children].slice(0, 6).forEach((item, i) => item.animate(
          [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }],
          { delay: 40 * i, duration: 280, fill: 'backwards', easing: 'cubic-bezier(.22,1,.36,1)' }
        ));
      }
    }
  }
  updateCurrentSection();
}
// ── Folder-wide search ─────────────────────────────────────────────────────
// The main process walks the folder and returns grouped matches; the renderer
// only draws them. Unsaved documents are searched as the editor shows them.
function scheduleSearch(delay = 220) {
  clearTimeout(searchTimer);
  const seq = ++searchState.seq;
  const { query, regex, includeDrafts } = searchState;
  searchState.results = null;
  searchState.error = '';
  searchState.regexError = '';
  if (regex && query.trim()) {
    try { new RegExp(query); }
    catch (error) {
      const detail = /unterminated character class/i.test(error.message)
        ? '字符组缺少右方括号 ]。' : '请检查括号、转义符或量词。';
      searchState.regexError = '正则表达式无效，' + detail;
    }
  }
  if (searchState.regexError || (!folder && !includeDrafts) || !query.trim()) {
    if (searchState.busy) api('cancelSearch').catch(() => {});
    searchState.busy = false;
    drawSearchResults();
    return;
  }
  searchState.busy = true;
  drawSearchResults();
  searchTimer = setTimeout(() => { runFolderSearch(query, seq).catch(error => notify(error.message, true)); }, delay);
}

async function runFolderSearch(query, seq) {
  const overrides = {};
  const drafts = [];
  for (const doc of documents.values()) {
    if (doc.path && doc.dirty) overrides[doc.path] = doc.editor.text();
    if (!doc.path && !cleanWelcome(doc) && searchState.includeDrafts) {
      drafts.push({ documentId: doc.id, name: displayName(doc), content: doc.editor.text() });
    }
  }
  try {
    const results = await api('searchFolder', query, {
      caseSensitive: searchState.caseSensitive, regex: searchState.regex, overrides, drafts
    });
    // A newer query owns the panel; a stale answer is dropped, never merged.
    if (seq !== searchState.seq) return;
    searchState.results = results; searchState.error = ''; searchState.busy = false;
  } catch (error) {
    if (seq !== searchState.seq) return;
    searchState.results = null; searchState.error = error.message; searchState.busy = false;
  }
  drawSearchResults();
}

/** One context snippet with the matched ranges marked and everything escaped. */
function snippetHTML(match) {
  const text = String(match.text || '');
  let html = '', cursor = 0;
  for (const [from, to] of match.ranges || []) {
    if (from < cursor) continue;
    html += escapeHTML(text.slice(cursor, from));
    html += from === to ? '<mark class="search-caret" aria-label="插入位置"></mark>'
      : `<mark>${escapeHTML(text.slice(from, to))}</mark>`;
    cursor = to;
  }
  return html + escapeHTML(text.slice(cursor));
}

function drawSearchResults() {
  const list = $('#folder-search-results');
  const summary = $('#folder-search-summary');
  if (!list || !summary) return;
  $('#literal-search').hidden = !searchState.regexError;
  $('#folder-search-input').setAttribute('aria-invalid', String(!!searchState.regexError));
  if (searchState.regexError) {
    summary.textContent = searchState.regexError;
    list.replaceChildren();
    return;
  }
  if (!folder && !searchState.includeDrafts) {
    summary.textContent = '';
    list.innerHTML = '<div class="empty-state"><p>先打开一个文件夹</p><small>搜索会在当前文件夹的 Markdown 文档中进行。</small><button class="primary" data-command="folder">打开文件夹</button></div>';
    return;
  }
  const { results, busy, error, query } = searchState;
  summary.textContent = busy ? '正在搜索…'
    : error ? error
    : !query.trim() ? '输入关键词开始搜索。'
    : !results ? ''
    : results.total ? `${results.files.length} ${results.files.some(file => file.documentId) ? '篇文稿' : '个文件'}，显示 ${results.total} 行匹配${results.truncated ? '（结果已截断）' : ''}`
    : '没有找到匹配的内容。';
  if (!busy && !error && query.trim() && results) {
    const { skippedLarge = 0, skippedSlow = 0 } = results;
    if (skippedLarge) summary.textContent += `（跳过 ${skippedLarge} 个超过 5 MB 的文件）`;
    if (skippedSlow) summary.textContent += `（跳过 ${skippedSlow} 行未完成的正则匹配）`;
  }
  if (!results || !results.files.length) { list.innerHTML = ''; return; }
  list.innerHTML = results.files.map(file => `<div class="search-file" role="listitem">
    <div class="search-file-heading"><strong>${escapeHTML(file.name)}</strong><span>${escapeHTML(file.relative)}</span></div>
    ${file.matches.map(match => `<button class="search-hit" data-search-hit ${file.documentId ? `data-search-document="${escapeHTML(file.documentId)}"` : `data-search-path="${escapeHTML(file.path)}"`} data-search-line="${match.line}" data-search-column="${match.column}" data-search-length="${match.ranges[0][1] - match.ranges[0][0]}">
      <span class="search-line">${match.line}</span><span class="search-text">${snippetHTML(match)}</span>
    </button>`).join('')}
  </div>`).join('');
}

/** Open a search hit and put the caret on the match. */
async function openSearchHit(element) {
  const { searchPath: path, searchDocument: id } = element.dataset;
  const line = Number(element.dataset.searchLine) || 1;
  const column = Number(element.dataset.searchColumn) || 1;
  const length = Number(element.dataset.searchLength) || 0;
  let doc = id ? documents.get(id) : [...documents.values()].find(candidate => candidate.path === path);
  if (id && !doc) { refreshSearch(); return; }
  if (!doc) {
    try { await openDocuments(await api('openPath', path)); }
    catch (error) { notify(error.message, true); return; }
    doc = [...documents.values()].find(candidate => candidate.path === path);
  }
  if (!doc) return;
  activate(doc.id);
  // Jumping makes the block holding the match the active one, so the hit is
  // visible even in the typeset view.
  requestAnimationFrame(() => { if (doc.editor.view.dom.isConnected) doc.editor.jumpTo(line, column, length); });
}

// ── File-tree operations ───────────────────────────────────────────────────
const parentFolderOf = file => String(file || '').replace(/[\\/][^\\/]*$/, '') || folder?.path || '';

/** A small modal prompt for the file-tree create / rename actions. */
function askEntryName(title, initial, hint, label = '名称') {
  return new Promise(resolve => {
    showDialog(title, `<label class="quick-filter"><span class="sr-only">${escapeHTML(label)}</span><input id="entry-name" type="text" value="${escapeHTML(initial || '')}" autocomplete="off"></label><p class="dialog-description">${escapeHTML(hint || '文件名会自动补上 .md 扩展名。')}</p><div class="dialog-actions"><button data-dismiss>取消</button><button class="primary" id="entry-name-confirm">确定</button></div>`);
    const input = $('#entry-name');
    input.focus();
    input.select();
    let settled = false;
    const finish = value => { if (settled) return; settled = true; if ($('#dialog').open) $('#dialog').close(); resolve(value); };
    const confirm = () => {
      const value = input.value.trim();
      if (!value) { input.focus(); return; }
      finish(value);
    };
    $('#entry-name-confirm').addEventListener('click', confirm);
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') { event.preventDefault(); confirm(); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(null); }
    });
    $('#dialog').addEventListener('close', () => finish(null), { once: true });
  });
}

/**
 * Apply the document identities the main process changed while it touched the
 * filesystem (a folder rename moved the files, a folder trash removed them).
 * Only the path and the name come from the main process — the text stays what
 * the editor shows, so a dirty document keeps its unsaved state.
 */
function applyPathUpdates(records) {
  if (!Array.isArray(records) || !records.length) return false;
  for (const record of records) {
    const doc = documents.get(record?.id);
    if (!doc) continue;
    doc.path = record.path;
    doc.name = record.name || doc.name;
    // A file that went to the trash leaves the document unsaved, so its
    // baseline becomes empty and the next save asks for a location.
    if (!record.path) doc.savedContent = '';
    updateDirty(doc);
  }
  updateChrome();
  saveSession();
  return true;
}

/**
 * Run one file-tree action. Creation and renaming ask for a name here; the main
 * process validates it and performs the filesystem work inside the folder.
 */
async function runFileOperation(action, target, isDirectory) {
  if (!folder) { notify('请先打开文件夹。', true); return; }
  try {
    if (action === 'pin-folder') {
      const result = await api('togglePinFolder', target || folder.path);
      prefs = { ...prefs, pinnedFolders: Array.isArray(result?.pinnedFolders) ? result.pinnedFolders : [] };
      drawSidebar();
      notify(result?.pinned ? '已固定当前文件夹' : '已取消固定当前文件夹');
      return;
    }
    if (action === 'refresh') {
      folder = (await api('refreshFolder')) || folder;
      drawSidebar();
      return;
    }
    if (action === 'reveal') { await api('revealPath', target || folder.path); return; }
    if (action === 'copy-path') { await api('writeClipboard', { text: target || folder.path }); notify('路径已复制到剪贴板'); return; }
    if (action === 'new-file' || action === 'new-folder') {
      const parent = target ? (isDirectory ? target : parentFolderOf(target)) : folder.path;
      const name = await askEntryName(action === 'new-file' ? '新建文件' : '新建文件夹', '', action === 'new-folder' ? '新文件夹会创建在所选位置。' : '文件名会自动补上 .md 扩展名。');
      if (!name) return;
      const result = await api('createEntry', parent, name, action === 'new-file' ? 'file' : 'folder');
      folder = { ...folder, entries: result.entries };
      drawSidebar();
      if (action === 'new-file') {
        await openDocuments(await api('openPath', result.path));
        notify(`已新建“${result.name}”。`);
      } else notify(`已新建文件夹“${result.name}”。`);
      return;
    }
    if (action === 'rename') {
      const before = String(target || '').replace(/^.*[\\/]/, '');
      const name = await askEntryName('重命名', before, '重命名 *.md 时可以省略扩展名，会自动补上。');
      if (!name || name === before) return;
      const normalizePath = value => {
        const normalized = value.replaceAll('\\', '/');
        return appPlatform === 'win32' ? normalized.toLowerCase() : normalized;
      };
      const source = normalizePath(target);
      const affected = [...documents.values()].filter(doc => {
        if (!doc.path) return false;
        const file = normalizePath(doc.path);
        return isDirectory ? file.startsWith(source + '/') : file === source;
      }).sort((a, b) => a.id.localeCompare(b.id));
      const rename = async () => {
        if (!isDirectory && affected.length) await flush(affected[0]);
        const result = await api('renameEntry', target, name);
        if (!result) return;
        applyPathUpdates(result.documents);
        const doc = documents.get(result.document?.id);
        if (doc) await applySavedDocument(doc, result.document);
        return result;
      };
      const operation = affected.reduceRight((next, doc) => () => documentOperation(doc, next), rename);
      const result = await operation();
      if (!result) return;
      if (result.entries) folder = { ...folder, entries: result.entries };
      drawSidebar();
      const warnings = result.warnings || result.document?.warnings;
      notify(warnings?.length ? warnings.join('\n') : '已重命名。', !!warnings?.length);
      const after = result.document?.path || result.to || result.path;
      if (after && target !== after) await offerLinkRepair({ before: target, after, isDirectory, documents, showDialog, notify, flush, api });
      return;
    }
    if (action === 'trash') {
      const result = await api('trashEntry', target);
      if (!result) return;
      if (result.entries) folder = { ...folder, entries: result.entries };
      // Trashing a folder makes every document opened from inside it unsaved.
      applyPathUpdates(result.documents);
      if (result.kind === 'document' && result.document) {
        const doc = documents.get(result.document.id);
        if (doc) { Object.assign(doc, { path: null, savedContent: '' }); updateChrome(); }
      }
      drawSidebar();
      notify(`已移到${trashName()}。`);
    }
  } catch (error) { notify(error.message, true); }
}

// ── Local link navigation ──────────────────────────────────────────────────
/** Jump to a heading (or any rendered element) with the given anchor id. */
function jumpToAnchor(doc, anchor) {
  if (!doc) return false;
  const wanted = safeDecode(anchor);
  const heading = headingForAnchor(headings(doc.content), wanted);
  if (heading) { doc.editor.jump(heading.line); return true; }
  // Footnote references and their back-links are elements, not headings.
  const element = document.getElementById(wanted) || document.querySelector(`[name="${CSS.escape(wanted)}"]`);
  if (element) { element.scrollIntoView({ block: 'center' }); return true; }
  return false;
}

/**
 * Follow one link from rendered content or from the active block.
 * Local Markdown files open in the app (with their anchor), other local files
 * go to the system after a confirmation, and web links leave through the
 * main-process allow-list.
 */
async function navigateLink(href) {
  const target = splitLinkTarget(href);
  if (target.kind === 'empty') return;
  if (target.kind === 'anchor') {
    if (!jumpToAnchor(current(), target.anchor)) notify(`找不到锚点“${target.anchor}”。`, true);
    return;
  }
  if (target.kind === 'external') {
    try { await api('openExternal', target.href); } catch (error) { notify(error.message, true); }
    return;
  }
  let resolved;
  try { resolved = await api('resolveLink', current().id, target.path); }
  catch (error) { notify(error.message, true); return; }
  if (!resolved.markdown) {
    try { await api('openLocalFile', resolved.path); } catch (error) { notify(error.message, true); }
    return;
  }
  let doc = [...documents.values()].find(candidate => candidate.path === resolved.path);
  if (doc) activate(doc.id);
  else {
    try { await openDocuments(await api('openPath', resolved.path)); }
    catch (error) { notify(error.message, true); return; }
    doc = [...documents.values()].find(candidate => candidate.path === resolved.path);
  }
  if (doc && target.anchor) {
    requestAnimationFrame(() => { if (doc.editor.view.dom.isConnected && !jumpToAnchor(doc, target.anchor)) notify(`找不到锚点“${target.anchor}”。`, true); });
  }
}

/** Persist the restorable session (folder, saved documents, current document). */
function saveSession(force = false) {
  if (quitting && !force) return;
  const files = [...documents.values()].filter(doc => doc.path).map(doc => doc.path);
  const key = JSON.stringify([folder?.path || null, files, current()?.path || null]);
  if (!force && key === lastSessionKey) return;
  lastSessionKey = key;
  // Sent right away: the key only changes when the document list does, and the
  // main process coalesces the writes. A debounce here could lose the session
  // when the window closes immediately after closing a document.
  return api('saveSession', { folder: folder?.path || null, files, active: current()?.path || null }).catch(() => {
    if (lastSessionKey === key) lastSessionKey = '';
  });
}

// headings() keeps the outline of the parse that rendered the current version,
// so the breadcrumb, the sidebar and [TOC] never run markdown-it a second time.
const outlineFor = content => headings(content);
function updateCurrentSection(lineNumber) {
  const doc = current();
  if (!doc?.editor) return;
  const state = doc.editor.view.state;
  const line = lineNumber ?? state.doc.lineAt(state.selection.main.head).number;
  const section = outlineFor(doc.content).findLast(item => item.line <= line);
  $('#breadcrumb').textContent = section?.title || '';
  for (const scope of ['#side-content .outline-item', '#desk-outline button']) {
    const active = $(`${scope}[aria-current]`);
    const target = section && $(`${scope}[data-line="${section.line}"]`);
    if (active !== target) {
      active?.removeAttribute('aria-current');
      target?.setAttribute('aria-current', 'location');
    }
  }
}
function captureSelection(doc = current()) {
  if (!doc) return null;
  const { from, to, empty } = doc.editor.view.state.selection.main;
  if (empty) return null;
  return { doc, from, to, source: doc.editor.text() };
}

function hideSelectionTools() {
  clearTimeout(selectionTimer);
  selectionTools.hidden = true;
}
function scheduleSelectionTools() {
  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    const selection = captureSelection();
    const focused = document.activeElement;
    const view = selection?.doc.editor.view;
    const main = $('.main-pane');
    const showFormat = prefs?.uiMode !== 'workbench';
    if (!selection || (!showFormat && !native) || selectionComposing || view.composing
      || selectingWithPointer || main.inert || $('#dialog').open
      || (focused !== view.contentDOM && !selectionTools.contains(focused))
      || (dismissedSelection?.doc === selection.doc && dismissedSelection.source === selection.source
          && dismissedSelection.from === selection.from && dismissedSelection.to === selection.to)) {
      selectionTools.hidden = true;
      return;
    }
    const edge = view.coordsAtPos(selection.to, -1);
    const bounds = $('#editor-host').getBoundingClientRect();
    if (!edge || edge.bottom < bounds.top || edge.top > bounds.bottom) {
      selectionTools.hidden = true;
      return;
    }
    for (const button of selectionTools.querySelectorAll('[data-selection-format]')) button.hidden = !showFormat;
    selectionTools.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = selectionTools;
    const left = Math.max(bounds.left + 4, Math.min(edge.left - width / 2, bounds.right - width - 4));
    const top = edge.top - height - 6 >= bounds.top ? edge.top - height - 6 : Math.min(edge.bottom + 6, bounds.bottom - height - 4);
    selectionTools.style.left = `${left}px`;
    selectionTools.style.top = `${top}px`;
  }, 120);
}
selectionTools.addEventListener('pointerdown', event => event.preventDefault());
document.addEventListener('pointerdown', event => {
  if (!selectionTools.contains(event.target)) hideSelectionTools();
  selectingWithPointer = !!event.target.closest?.('#editor-host');
  if (selectingWithPointer) dismissedSelection = null;
}, true);
for (const event of ['pointerup', 'pointercancel']) document.addEventListener(event, () => {
  if (!selectingWithPointer) return;
  selectingWithPointer = false;
  scheduleSelectionTools();
}, true);
document.addEventListener('focusin', event => {
  if (event.target === current()?.editor.view.contentDOM) scheduleSelectionTools();
  else if (!selectionTools.contains(event.target)) hideSelectionTools();
});
document.addEventListener('compositionstart', event => {
  if (!event.target.closest?.('#editor-host')) return;
  selectionComposing = true;
  hideSelectionTools();
});
document.addEventListener('compositionend', () => { selectionComposing = false; scheduleSelectionTools(); });
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || selectionTools.hidden) return;
  dismissedSelection = captureSelection();
  const inTools = selectionTools.contains(document.activeElement);
  hideSelectionTools();
  if (inTools) current()?.editor.view.focus();
}, true);
window.addEventListener('resize', scheduleSelectionTools);

async function linkSelection() {
  const selection = captureSelection();
  if (!selection) return;
  const href = await askEntryName('插入链接', 'https://', '输入网址、文档相对路径或文内锚点。', '链接地址');
  if (!href || selection.doc !== current() || selection.source !== selection.doc.editor.text()) return;
  if (/[<>\r\n]/.test(href)) throw new Error('链接地址不能包含尖括号或换行。');
  const view = selection.doc.editor.view;
  view.dispatch({ selection: { anchor: selection.from, head: selection.to } });
  selection.doc.editor.wrap('[', `](<${href.replaceAll(' ', '%20')}>)`);
}

async function copySelectionImage() {
  const selection = captureSelection();
  if (!native || !selection || busy) return;
  const { doc, from, to, source } = selection;
  const name = displayName(doc);
  const mathNumbering = !!prefs.mathNumbering;
  busy = true;
  const target = document.createElement('article');
  target.className = 'print-document prose write-surface';
  try {
    await flush(doc);
    await ensureRenderers(source);
    const html = renderSelectedMarkdown(source, doc.id, { from, to }, { chrome: false, mathNumbering });
    if (!html.trim()) throw new Error('选区没有可显示的内容。');
    target.innerHTML = html;
    document.body.append(target);
    await renderDiagrams(target);
    await api('copySelectionImage', doc.id, pngRequest(name, target));
    notify('选区已复制为图片');
  } finally {
    target.remove();
    busy = false;
  }
}

function writingAnchor(source, from, to) {
  return { from, to, quote: source.slice(from, to), prefix: source.slice(Math.max(0, from - 48), from), suffix: source.slice(to, to + 48) };
}

function findWritingAnchor(source, anchor) {
  if (anchor.orphaned) return null;
  const matchesContext = (from, to) => from >= anchor.prefix.length
    && source.startsWith(anchor.prefix, from - anchor.prefix.length) && source.startsWith(anchor.suffix, to);
  const samePosition = source.slice(anchor.from, anchor.to) === anchor.quote;
  if (samePosition && matchesContext(anchor.from, anchor.to)) return anchor;
  let first = -1, contextMatch = -1, multiple = false;
  for (let from = source.indexOf(anchor.quote); from >= 0; from = source.indexOf(anchor.quote, from + 1)) {
    if (first === -1) first = from;
    else multiple = true;
    if (!matchesContext(from, from + anchor.quote.length)) continue;
    if (contextMatch !== -1) return null;
    contextMatch = from;
  }
  const from = contextMatch !== -1 ? contextMatch : multiple ? -1 : first;
  return from === -1 ? null : writingAnchor(source, from, from + anchor.quote.length);
}

function writingNotesRows(doc, withTitle = true) {
  if (doc.notes === undefined) return '';
  const source = doc.editor.text();
  const rows = doc.notes.map(note => {
    const found = findWritingAnchor(source, note.anchor);
    return `<div class="writing-note" data-note-id="${escapeHTML(note.id)}">
      <button type="button" class="writing-note-jump" data-writing-note-action="jump" ${found ? '' : 'disabled'}>${escapeHTML(note.text)}</button>
      <small>${found ? (note.done ? '已完成' : escapeHTML([...note.anchor.quote].slice(0, 40).join(''))) : '需重新定位'}</small>
      <div class="writing-note-actions">
        <button type="button" data-writing-note-action="edit">编辑</button>
        <button type="button" data-writing-note-action="relocate" title="选中新文字后重新定位">重新定位</button>
        <button type="button" data-writing-note-action="toggle">${note.done ? '重新打开提示' : '完成'}</button>
      </div></div>`;
  }).join('');
  return rows && withTitle ? `<h3>续写提示</h3>${rows}` : rows;
}

function writingNotesHTML(doc) {
  return native && doc ? `<section id="writing-notes" aria-label="续写提示">${writingNotesRows(doc)}</section>` : '';
}

function drawWritingNotes(doc) {
  refreshInspector();
  const panel = $('#writing-notes');
  if (current() === doc && panel) panel.innerHTML = writingNotesRows(doc);
}
async function loadWritingNotes(doc) {
  const seq = doc.noteLoad = (doc.noteLoad || 0) + 1;
  const notes = await api('listWritingNotes', doc.id);
  if (!documents.has(doc.id) || seq !== doc.noteLoad) return;
  doc.notes = notes.map(note => {
    const pending = doc.pendingNoteAnchors?.get(note.id);
    return pending ? { ...note, anchor: pending.anchor } : note;
  });
  drawWritingNotes(doc);
}

function mapWritingNotes(doc, update) {
  if (!doc.notes?.length) return;
  const previousText = update.startState.doc.toString(), source = update.state.doc.toString();
  doc.pendingNoteAnchors ||= new Map();
  doc.notes = doc.notes.map(note => {
    if (note.anchor.orphaned) {
      const { orphaned, ...original } = note.anchor;
      const restored = findWritingAnchor(source, original);
      if (!restored || !source.includes(original.prefix + original.quote + original.suffix)) return note;
      const previousAnchor = doc.pendingNoteAnchors.get(note.id)?.previousAnchor || note.anchor;
      doc.pendingNoteAnchors.set(note.id, { type: 'relocate', id: note.id, previousAnchor, anchor: restored });
      return { ...note, anchor: restored };
    }
    const anchor = findWritingAnchor(previousText, note.anchor);
    if (!anchor) return note;
    const { from, to } = movedParagraphRange(update, anchor) || {
      from: update.changes.mapPos(anchor.from, 1), to: update.changes.mapPos(anchor.to, -1)
    };
    const mapped = source.slice(from, to) === anchor.quote ? writingAnchor(source, from, to)
      : from < to ? findWritingAnchor(source, anchor) : null;
    const next = mapped || { ...anchor, orphaned: true };
    if (JSON.stringify(next) === JSON.stringify(note.anchor)) return note;
    const previousAnchor = doc.pendingNoteAnchors.get(note.id)?.previousAnchor || note.anchor;
    doc.pendingNoteAnchors.set(note.id, { type: 'relocate', id: note.id, previousAnchor, anchor: next });
    return { ...note, anchor: next };
  });
}

function saveWritingAnchors(doc) {
  if (!doc.pendingNoteAnchors?.size) return doc.noteWrite;
  if (doc.noteWrite) return doc.noteWrite.then(() => saveWritingAnchors(doc));
  doc.noteWrite = (async () => {
    for (const [id, change] of [...doc.pendingNoteAnchors]) {
      const saved = await api('updateWritingNote', doc.id, change);
      const pending = doc.pendingNoteAnchors.get(id);
      if (pending === change) {
        doc.pendingNoteAnchors.delete(id);
        doc.notes = doc.notes.map(note => note.id === id ? saved : note);
      } else if (pending && JSON.stringify(saved.anchor) === JSON.stringify(change.anchor)) {
        pending.previousAnchor = saved.anchor;
      } else if (pending) {
        doc.pendingNoteAnchors.delete(id);
        doc.notes = doc.notes.map(note => note.id === id ? saved : note);
      }
    }
  })().finally(() => { doc.noteWrite = null; });
  return doc.noteWrite;
}

async function persistWritingAnchors(doc) {
  try { await saveWritingAnchors(doc); }
  catch (error) { notify(`续写提示的位置还未保存：${error.message}`, true); }
}

async function changeWritingNote(doc, change) {
  if (!doc.path || !doc.dirty) await saveWritingAnchors(doc);
  if (change.type === 'relocate') doc.pendingNoteAnchors?.delete(change.id);
  await api('updateWritingNote', doc.id, change);
  await loadWritingNotes(doc);
}
async function addWritingNote() {
  const selection = captureSelection();
  if (!native || !selection) return;
  const { doc, source, from, to } = selection;
  const text = await askEntryName('留个续写提示', '', '下次打开这篇文稿时，可以从大纲跳回这段文字。', '续写提示');
  if (!text || current() !== doc || doc.editor.text() !== source) return;
  await flush(doc);
  await changeWritingNote(doc, { type: 'add', id: crypto.randomUUID(), text, anchor: writingAnchor(source, from, to) });
  sideMode = 'outline';
  if (!compactLayout.matches) setSidebarVisible(true);
  drawSidebar();
  notify('续写提示已保存');
}

async function writingNoteAction(button) {
  const doc = current();
  const note = doc?.notes?.find(record => record.id === button.closest('[data-note-id]').dataset.noteId);
  if (!note) return;
  const action = button.dataset.writingNoteAction;
  if (action === 'jump') {
    const anchor = findWritingAnchor(doc.editor.text(), note.anchor);
    if (!anchor) { drawWritingNotes(doc); return; }
    dismissCompactSidebar();
    const view = doc.editor.view;
    view.dispatch({ selection: { anchor: anchor.from, head: anchor.to }, scrollIntoView: true });
    view.focus();
  } else if (action === 'edit') {
    const text = await askEntryName('编辑续写提示', note.text, '更新这段文字的续写提示。', '续写提示');
    if (text && current() === doc) await changeWritingNote(doc, { type: 'edit', id: note.id, text });
  } else if (action === 'toggle') {
    await changeWritingNote(doc, { type: 'complete', id: note.id, done: !note.done });
  } else if (action === 'relocate') {
    const selection = captureSelection(doc);
    if (!selection) { notify('先在稿件中选中新位置的文字。'); return; }
    await changeWritingNote(doc, { type: 'relocate', id: note.id, anchor: writingAnchor(selection.source, selection.from, selection.to) });
  }
}
bridge.onWritingNotesChanged?.(id => {
  const doc = documents.get(id);
  if (doc) loadWritingNotes(doc).catch(error => notify(error.message, true));
});

function updateSelectionStatus(state) {
  refreshInspector();
  const range = state.selection.main;
  const pos = range.head, line = state.doc.lineAt(pos);
  $('#position').textContent = `行 ${line.number}，列 ${pos - line.from + 1}`;
  $('#selection-status').textContent = range.empty ? '' : `已选 ${[...state.sliceDoc(range.from, range.to)].length} 字`;
  updateCurrentSection(line.number);
}
function selectionChanged(doc, update) {
  if (update.docChanged) mapWritingNotes(doc, update);
  if (native && update.docChanged) trackWriting(doc, update);
  if (doc !== current()) return;
  updateSelectionStatus(update.state);
  scheduleView(doc);
  if (update.selectionSet || update.docChanged) scheduleSelectionTools();
  const pos = update.state.selection.main.head;
  // Only a naked caret should recentre the viewport. Recentring on a growing
  // selection makes drag-select fight the scrolling underneath the pointer.
  if (prefs?.typewriter && prefs.typewriterCenter !== false && update.selectionSet && update.state.selection.main.empty) queueMicrotask(() => { if (update.view.dom.isConnected) update.view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) }); });
}
// Imported here to keep the editor implementation's public API small.
import { EditorView } from '@codemirror/view';

function notifySourceFallback(doc, startupNotice = '') {
  if (!doc) return false;
  const { view } = doc.editor;
  const length = view.state.doc.length;
  if (length <= LIVE_PREVIEW_LIMIT) doc.notifiedSourceFallback = false;
  if (bootstrapping || doc.id !== activeId || doc.notifiedSourceFallback || view.dom.dataset.inkstoneLayout !== 'source-fallback') return false;
  const message = livePreviewFallbackMessage(length, sourceMode);
  if (!message) return false;
  doc.notifiedSourceFallback = true;
  notify(startupNotice ? message + '。' + startupNotice : message);
  return true;
}

// Resolve a document title only on explicit [[ input. Do not scan a folder
// for a normal keystroke, or invent paths for a draft with no save location.
async function linkSuggestions(doc, input) {
  const [name, section] = input.split('#');
  const stem = file => file.name.replace(/\.(?:md|markdown|mdown|txt)$/i, '');
  const query = name.toLowerCase();
  const matches = (folder && doc.path ? flattenFiles(folder.entries) : [])
    .filter(f => f.path !== doc.path && f.name.toLowerCase().includes(query))
    .map(f => ({ ...f, href: documentHref(doc.path,f.path) })).filter(f => f.href);
  const suggestions = [];
  if (section === undefined) {
    for (const f of matches.slice(0,50)) suggestions.push({ label:stem(f), href:f.href, detail:decodeURIComponent(f.href) });
  }
  const addSections = (source, file, search) => {
    for (const h of headings(source)) {
      if (suggestions.length >= 60) break;
      if (!h.title.toLowerCase().includes(search.toLowerCase())) continue;
      suggestions.push({ label:h.title, href:(file?.href || '')+'#'+encodeURIComponent(h.id), detail:file?.name || '本文标题' });
    }
  };
  if (!name || section === undefined) addSections(doc.content,null,section ?? input);
  else for (const f of matches.slice(0,4)) {
    const open = [...documents.values()].find(d => d.path === f.path);
    const source = open?.content ?? (await api('previewLink',doc.id,f.href).catch(() => null))?.excerpt;
    if (source) addSections(source,f,section);
  }
  return suggestions;
}

async function addDocument(record, focusEditor) {
  if (documents.has(record.id)) { activate(record.id, focusEditor); return; }
  const doc = { ...record, draftNumber: record.path ? 0 : ++draftNumber, savedContent: record.dirty ? '' : record.content };
  doc.pinned = !!record.desk?.pinned;
  doc.favorite = !!record.desk?.favorite;
  documents.set(doc.id, doc);
  const mount = document.createElement('div'); mount.className = 'editor-mount';
  doc.mount = mount;
  doc.editor = createEditor(mount, doc, content => {
    doc.content = content; doc.statistics = null; updateDirty(doc); doc.error = '';
    notifySourceFallback(doc);
    clearTimeout(doc.timer);
    doc.timer = setTimeout(async () => {
      try {
        await flush(doc);
        if (prefs.autoSave && doc.path && doc.dirty) await save(doc);
      } catch (error) { doc.error = '保存失败'; notify(error.message, true); }
      updateChrome();
    }, 500);
    updateChrome();
    refreshSearch();
    clearTimeout(doc.statsTimer);
    doc.statsTimer = setTimeout(() => {
      if (doc.id !== activeId) return;
      updateStats();
      // Ordinary text edits never change the file tree or its expanded folders.
      if (sideMode === 'outline' || sideMode === 'articles' || doc.id === welcomeId) drawSidebar();
    }, 180);
  }, update => selectionChanged(doc, update), command => runCommand(command), file => insertImage(file, doc), href => navigateLink(href), input => linkSuggestions(doc, input));
  doc.editor.setSpellcheck(!!(prefs.spellcheck || prefs.spellCheckWhileTyping));
  doc.editor.setReadOnly(!!prefs.readOnly);
  doc.editor.view.scrollDOM.addEventListener('scroll', () => {
    if (doc.id !== activeId) return;
    updateScrollEdge(doc);
    scheduleView(doc);
    scheduleSelectionTools();
    // On the untouched guide the caret stays at line one during reading.
    // Follow the visible section until the writer clicks into the manuscript.
    const { view } = doc.editor;
    if (cleanWelcome(doc) && !view.hasFocus && !sourceMode) {
      const { scrollTop, clientHeight, scrollHeight } = view.scrollDOM;
      const bottom = scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2;
      const block = view.lineBlockAtHeight(scrollTop + clientHeight * .2 - view.documentPadding.top);
      updateCurrentSection(bottom ? view.state.doc.lines : view.state.doc.lineAt(block.from).number);
    }
  }, { passive: true });
  activate(doc.id, focusEditor);
}
function updateScrollEdge(doc, reset = false) {
  const top = doc.editor.view.scrollDOM.scrollTop;
  $('#editor-host').classList.toggle('has-scroll', top > 4);
  if (reset || !compactLayout.matches || top < 12) {
    $('.main-pane').classList.remove('tools-folded');
  } else {
    if (Math.abs(top - lastToolbarScroll) < 16) return;
    if (!$('.reading-controls').contains(document.activeElement)) {
      $('.main-pane').classList.toggle('tools-folded', top > 80 && top > lastToolbarScroll);
    }
  }
  lastToolbarScroll = top;
}
/**
 * Open documents requested from the menu, the palette, the sidebar, a dropped
 * file or the command line. A pristine welcome page is closed first so the
 * opened document takes its place instead of leaving an extra tab behind.
 */
async function openDocuments(records) {
  const list = (Array.isArray(records) ? records : [records]).filter(Boolean);
  if (!list.length) return null;
  const welcome = welcomeId ? documents.get(welcomeId) : null;
  if (welcome && documents.size === 1 && !welcome.dirty && !welcome.path) {
    welcomeId = null;
    await closeDocument(welcome.id, false);
  }
  for (const record of list) await addDocument(record);
  await adoptFolderFromMain();
  return list.at(-1).id;
}
/**
 * A file opened while no workspace is open makes its own directory the file
 * tree root in the main process. Mirror that here so the tree lists the
 * neighbours of the file that was just opened. The sidebar keeps its current
 * show / hide state (hidden by default, like Typora) and the main process is the
 * only place that decides which folder is current.
 */
async function adoptFolderFromMain() {
  if (!native || folder) return;
  const info = await api('activeFolder').catch(() => null);
  if (!info?.path || folder) return;
  folder = info;
  // The file tree is what the sidebar should offer next time it opens. A panel
  // the user already has in front of them stays as it is, and the sidebar's
  // visibility is never changed here.
  if (document.body.classList.contains('sidebar-hidden')) sideMode = 'files';
  drawSidebar();
  saveSession();
}
function activate(id, focusEditor = current()?.mount?.contains(document.activeElement)) {
  // An in-cell draft belongs to the outgoing document. Commit it before its
  // mount is detached; the background flush / autosave path never does this.
  if (activeId && activeId !== id) {
    const outgoing = documents.get(activeId);
    outgoing?.editor?.commitActiveCell();
    // Files → "Save without asking when switch files on side panel": named
    // dirty documents are written to disk instead of waiting for Save. Untitled
    // drafts still keep their edits and keep showing the dirty marker.
    if (prefs?.saveWithoutAsking && outgoing?.path && outgoing.dirty) {
      save(outgoing).catch(error => {
        outgoing.error = '保存失败';
        notify(error.message, true);
        updateChrome();
      });
    }
  }
  if (activeId !== id) {
    if (current() && !bootstrapping) cacheView(current());
    hideSelectionTools();
    dismissedSelection = null;
    selectionComposing = false;
  }
  activeId = id;
  const doc = current();
  const host = $('#editor-host');
  const remounted = doc.mount.parentNode !== host;
  if (remounted) host.replaceChildren(doc.mount);
  if (remounted) restoreView(doc);
  doc.editor.setSource(sourceMode);
  notifySourceFallback(doc);
  updateScrollEdge(doc, true);
  doc.editor.view.requestMeasure();
  updateChrome(); updateStats(); drawSidebar(); updateSelectionStatus(doc.editor.view.state); saveSession();
  if (focusEditor) focusActiveEditor(id);
  if (remounted && !sourceMode) {
    renderDiagrams(doc.mount).then(() => {
      if (current() === doc && doc.mount.isConnected) doc.editor.view.requestMeasure();
    }).catch(() => {});
  }
  if (native && !cleanWelcome(doc)) loadWritingNotes(doc).catch(error => notify(error.message, true));
}

function focusActiveEditor(id) {
  if (id === activeId && !$('.main-pane').inert && !$('#dialog').open) current()?.editor.view.focus();
}
/**
 * Mirror asset-reference rewrites made by the main process (a Save As into a
 * folder that already owns a different image with the same name) into the live
 * editor. Starting from the editor's own text keeps anything typed while the
 * save was in flight, and one minimal replacement stays undoable.
 */
async function applyAssetRewrites(doc, rewritten) {
  if (!doc?.editor || !Array.isArray(rewritten) || !rewritten.length) return;
  const { rewriteAssetReferences } = await import('../electron/asset-references.mjs');
  const before = doc.editor.text();
  const after = rewriteAssetReferences(before, rewritten);
  if (after === before) return;
  // Trim the untouched head and tail so only the reference itself changes.
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endBefore = before.length, endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) { endBefore--; endAfter--; }
  doc.editor.applyChange({ from: start, to: endBefore, insert: after.slice(start, endAfter) });
}
/**
 * Mirror a Save As / rename image-root relocation into the live text. The main
 * process edits only the actual leading front matter key; the renderer applies
 * the same edit to the current buffer, and only while that key still holds the
 * value the save started from. Text typed during the save is therefore kept,
 * and a code fence or body line with the same spelling is never touched.
 */
function applyImageRootRewrite(doc, rewrite) {
  if (!doc?.editor || !rewrite || typeof rewrite.expected !== 'string' || typeof rewrite.value !== 'string') return;
  const change = replaceFrontMatterImageRoot(doc.editor.text(), rewrite.expected, rewrite.value);
  if (change) doc.editor.applyChange(change);
}

function updateDirty(doc) {
  doc.dirty = !!doc.recovered || doc.content !== doc.savedContent;
}

function documentOperation(doc, action) {
  const pending = (doc.operation || Promise.resolve()).catch(() => {}).then(() => {
    if (documents.get(doc.id) === doc) return action();
  });
  doc.operation = pending;
  return pending.finally(() => {
    if (doc.operation === pending) delete doc.operation;
  });
}

async function applySavedDocument(doc, saved) {
  await applyAssetRewrites(doc, saved.rewritten);
  applyImageRootRewrite(doc, saved.imageRootRewrite);
  doc.path = saved.path;
  doc.name = saved.name;
  if (saved.encoding) doc.encoding = saved.encoding;
  doc.savedContent = saved.content;
  doc.recovered = !!saved.recovered;
  doc.error = '';
  updateDirty(doc);
  if (doc.dirty) await flush(doc);
  else await persistWritingAnchors(doc);
  if (native && doc.path && doc.pinned && !doc.desk?.pinned) {
    doc.desk = await api('deskFlag', doc.id, 'pinned', true).catch(() => doc.desk);
  }
  if (saved.warnings?.length) notify(saved.warnings.join('\n'), true);
  doc.editor.view.dispatch({ effects: [] });
  updateChrome();
  saveSession();
}

function save(doc = current(), saveAs = false, { commitCell = false } = {}) {
  if (doc) return documentOperation(doc, () => saveNow(doc, saveAs, { commitCell }));
}

async function saveNow(doc, saveAs, { commitCell = false } = {}) {
  doc.saving = true;
  clearTimeout(doc.savedFeedback);
  doc.savedFeedback = null;
  if (doc === current()) updateChrome();
  try {
    // An explicit save reads the document immediately. A cell draft lives only
    // in the in-cell editor until it is committed, so commit it first. Autosave
    // and background flushes call here without the flag and must leave the
    // active cell (and its focus) alone.
    if (commitCell) doc.editor.commitActiveCell({ focus: true });
    // Typora's Edit → Line Endings → Insert Final New Line On Save: the real
    // editor text gets the break so the saved file and savedContent stay equal.
    if (prefs.insertFinalNewLine && doc.content && !/[\r\n]$/.test(doc.content)) doc.editor.appendTrailingNewline();
    doc.savingContent = doc.content;
    await flush(doc);
    const saved = await api('saveDocument', doc.id, saveAs);
    if (!saved) return;
    // Clashing images may have been renamed to a free name: apply the rewrite to
    // the live text before touching savedContent, otherwise the stale reference
    // would be flushed back into the store on the next save.
    await applySavedDocument(doc, saved);
    if (native && !doc.dirty && doc.path) {
      doc.savedFeedback = setTimeout(() => {
        doc.savedFeedback = null;
        if (doc === current()) updateChrome();
      }, 1600);
    }
    await adoptFolderFromMain();
    refreshSearch();
    if (folder) { folder = await api('refreshFolder'); drawSidebar(); }
  } finally { doc.saving = false; delete doc.savingContent; updateChrome(); }
}
async function closeDocument(id, createReplacement = true, includePath = false, park = false) {
  const doc = documents.get(id);
  if (!doc) return true;
  return (await documentOperation(doc, () => closeDocumentNow(doc, createReplacement, includePath, park))) ?? true;
}
async function closeDocumentNow(doc, createReplacement, includePath, park) {
  const { id } = doc;
  // Closing (or quitting) reads the document for the save prompt; a dirty cell
  // draft must be part of it. `closeDocument` is only reached from an explicit
  // close / quit loop, never from the background flush.
  doc.editor.commitActiveCell();
  const closingText = doc.content;
  await flush(doc);
  const pending = [...(doc.pendingNoteAnchors?.values() || [])];
  // Do not leave the editor writable between the final flush and a native
  // save prompt. Restore interaction immediately on cancellation or failure.
  if (native && (doc.dirty || doc.path || doc.added)) await cacheView(doc);
  if (doc.content !== closingText) {
    notify('关闭期间文稿有更新，请检查后重新关闭。');
    return false;
  }
  const wasEditing = doc.mount.contains(document.activeElement);
  doc.mount.inert = true;
  let closed;
  try { closed = await api('closeDocument', id, true, pending, park); }
  finally {
    doc.mount.inert = false;
    if (!closed && wasEditing) focusActiveEditor(id);
  }
  if (closed?.parked && !quitting) notify('已放入草稿箱，可从写作台继续。');
  if (!closed) return false;
  if (closed.warnings?.length) notify(closed.warnings.join('\n'), true);
  const wasActive = activeId === id;
  clearTimeout(doc.viewTimer); clearTimeout(doc.timer); clearTimeout(doc.statsTimer); doc.editor.destroy(); documents.delete(id); refreshSearch();
  if (!wasActive) {
    updateChrome(); drawSidebar(); saveSession();
  } else if (documents.size) {
    activate([...documents.keys()].at(-1), wasEditing);
  } else {
    activeId = undefined;
    if (createReplacement) await addDocument(await api('newDocument', ''), wasEditing);
    else saveSession();
  }
  return includePath ? closed : true;
}
// External changes are shown one at a time: the queue keeps a second prompt
// from silently replacing the first, and waits while another dialog is open.
const externalQueue = [];
let externalPrompt = null, dialogPurpose = null, closingForAction = false;
/** Put the prompt that is currently on screen back in front of the queue. */
function deferExternalPrompt() {
  if (!externalPrompt) return;
  const key = externalPrompt;
  externalPrompt = null;
  if (!externalQueue.includes(key)) externalQueue.unshift(key);
}
function queueExternalPrompt(id, kind = 'modified') {
  if (!documents.has(id)) return;
  const key = `${id}:${kind}`;
  if (externalPrompt === key || externalQueue.includes(key)) return;
  externalQueue.push(key);
  showNextExternalPrompt();
}
function showNextExternalPrompt() {
  if (externalPrompt || !externalQueue.length) return;
  if ($('#dialog').open) return;
  const key = externalQueue.shift();
  const [id, kind] = key.split(':');
  const doc = documents.get(id);
  if (!doc) { showNextExternalPrompt(); return; }
  externalPrompt = key;
  const safe = escapeHTML(doc.name);
  if (kind === 'deleted') {
    showDialog('文件已被删除', `<p class="dialog-description">磁盘上的“${safe}”已被其他程序删除。可以另存为新的文件，或保留为未保存的文档继续编辑。</p><div class="dialog-actions"><button data-external-action="detach">保留为未保存文档</button><button class="primary" data-external-action="save-as">另存为…</button></div>`, 'external');
    return;
  }
  showDialog('文件已在编辑器外修改', `<p class="dialog-description">磁盘上的“${safe}”已发生变化。重新加载会读取磁盘版本，当前的未保存内容会另存为恢复副本（不会自动删除）；保留本地内容后，下一次保存会覆盖磁盘版本，磁盘版本会先写入保存历史。</p><div class="dialog-actions"><button data-external-action="keep-local">保留本地内容</button><button class="primary" data-external-action="reload">重新加载磁盘版本</button></div>`, 'external');
}
async function applyDiskVersion(id, record) {
  const doc = documents.get(id);
  if (!doc) return;
  doc.savedContent = record.content;
  if (record.encoding) doc.encoding = record.encoding;
  doc.error = '';
  doc.editor.setContent(record.content);
  doc.dirty = doc.content !== record.content;
  updateChrome(); updateStats(); drawSidebar();
}
async function handleExternalChange(id, kind = 'modified') {
  const doc = documents.get(id);
  if (!doc) return;
  // A clean document is replaced silently, the way Typora does it; only local
  // edits need a decision from the user.
  if (kind !== 'deleted' && !doc.dirty && !doc.saving) {
    try {
      await applyDiskVersion(id, await api('reloadDocument', id));
      notify(`“${doc.name}”已在磁盘上更新，已自动重新加载。`);
    } catch (error) { notify(error.message, true); }
    return;
  }
  queueExternalPrompt(id, kind);
}
async function resolveExternalPrompt(action) {
  const key = externalPrompt;
  if (!key) return;
  const [id] = key.split(':');
  // Cleared before closing so the dialog's own close handler only advances the
  // queue and never treats this as a dismissal.
  externalPrompt = null;
  const doc = documents.get(id);
  try {
    if (!doc) {
      // The document was closed while the prompt was on screen.
    } else if (action === 'keep-local') {
      await api('acceptExternalChange', id);
      notify(`已保留本地内容。下一次保存“${doc.name}”会覆盖磁盘版本，被覆盖的磁盘版本已写入保存历史。`);
    } else if (action === 'reload') {
      const record = await api('reloadDocument', id);
      await applyDiskVersion(id, record);
      notify(record.discarded ? `已重新加载磁盘版本。本地内容已另存为：${record.discarded}` : '已重新加载磁盘版本。');
    } else if (action === 'save-as') {
      await save(doc, true, { commitCell: true });
    } else if (action === 'detach') {
      const record = await api('detachDocument', id);
      Object.assign(doc, { path: null, name: record.name, savedContent: '' });
      doc.error = '';
      updateChrome(); drawSidebar();
      notify('该文档已保留为未保存文档，请选择位置另存为。');
    }
  } catch (error) { notify(error.message, true); }
  const node = $('#dialog');
  if (node.open) {
    // The dialog's `close` event arrives asynchronously; remember that this
    // close belongs to the action so it cannot dismiss the next prompt.
    closingForAction = true;
    node.close();
  }
  showNextExternalPrompt();
}
// Inkstone ships six original built-in themes styled after common layouts; they
// are opened through the same local-only loader as user themes (the bundled CSS
// stays self-contained and uses system font stacks only, nothing leaves the app).
const BUILTIN_THEMES = [
  ['builtin:github', 'Github'], ['builtin:gothic', 'Gothic'], ['builtin:newsprint', 'Newsprint'],
  ['builtin:night', 'Night'], ['builtin:pixyll', 'Pixyll'], ['builtin:whitey', 'Whitey']
];
const THEME_LABELS = {
  system: '跟随系统', light: '浅色', dark: '深色', sepia: '纸张',
  ...Object.fromEntries(BUILTIN_THEMES)
};
const THEME_IDS = new Set(['system', 'light', 'dark', 'sepia', ...BUILTIN_THEMES.map(([id]) => id)]);
const isLinkedTheme = value => String(value).startsWith('custom:') || String(value).startsWith('builtin:');
const isDarkThemeId = value => value === 'dark' || value === 'builtin:night';
function activeThemeId() {
  if (prefs.theme === 'system') {
    if (!systemDark.matches) return 'light';
    return prefs.useSeparateDarkTheme !== false && prefs.themeDark ? prefs.themeDark : 'dark';
  }
  return prefs.theme;
}
async function applyCustomTheme(value) {
  // Theme reads are asynchronous. A slower older read must not overwrite the
  // theme the user selected afterwards, including a switch back to built-in.
  const request = ++customThemeSeq;
  if (!isLinkedTheme(value)) { document.getElementById('custom-theme')?.remove(); return; }
  let css;
  try { css = await api('readTheme', value); }
  catch (error) { if (request === customThemeSeq) throw error; return; }
  if (request !== customThemeSeq) return;
  const node = document.getElementById('custom-theme') || Object.assign(document.createElement('style'), { id: 'custom-theme' });
  node.textContent = css;
  if (!node.isConnected) document.head.append(node);
}
function sizeTitleBar() {
  const root = document.documentElement;
  if (!root.dataset.ui) return;
  const zoom = bridge.getZoomFactor?.() ?? titleBarInfo.zoom;
  const metrics = titleBarMetrics(titleBarInfo, root.dataset.ui, zoom);
  root.style.setProperty('--titlebar-height', `${metrics.height}px`);
  root.style.setProperty('--titlebar-controls-width', `${metrics.controls}px`);
  root.style.setProperty('--traffic-light-space', `${metrics.trafficLights}px`);
}
if (native) {
  window.addEventListener('resize', sizeTitleBar);
  window.addEventListener('focus', sizeTitleBar);
}
async function zoomWindow(delta) {
  titleBarInfo.zoom = await api('zoom', delta);
  sizeTitleBar();
}
function effectiveUiLanguage() {
  if (prefs.language === 'en') return 'en';
  if (prefs.language === 'zh-Hans') return 'zh-Hans';
  return /^zh/i.test(navigator.language || '') ? 'zh-Hans' : 'en';
}
function applyPreferences() {
  applyUiLanguage(effectiveUiLanguage());
  refreshNotificationLanguage();
  const themeId = activeThemeId();
  const custom = isLinkedTheme(themeId);
  const theme = custom ? (isDarkThemeId(themeId) ? 'dark' : 'light') : isDarkThemeId(themeId) ? 'dark' : themeId;
  document.documentElement.dataset.theme = theme;
  document.documentElement.toggleAttribute('data-custom-theme', custom);
  document.documentElement.dataset.editorFont = prefs.editorFont || 'system';
  document.documentElement.dataset.paragraphMoves = prefs.paragraphMoves ? 'on' : 'off';
  document.documentElement.dataset.toolbar = prefs.toolbarStyle || 'standard';
  document.documentElement.style.setProperty('--editor-size', `${prefs.fontSizeMode === 'custom' ? prefs.fontSize : 16}px`);
  document.documentElement.style.setProperty('--editor-width', `${prefs.lineWidth}px`);
  document.documentElement.style.setProperty('--sidebar-width', `${Number(prefs.sidebarWidth) || 240}px`);
  $('#sidebar-resizer').setAttribute('aria-valuenow', Number(prefs.sidebarWidth) || 240);
  // Retain the stored layout IDs for existing installations and custom themes.
  const ui = prefs.uiMode === 'workbench' ? 'workbench' : 'typora';
  if (document.documentElement.dataset.ui !== ui) {
    document.documentElement.dataset.ui = ui;
    // Move the same buttons so keyboard navigation follows their visual order.
    const files = $('.topbar .file-actions');
    if (ui === 'typora') $('.window-tools').append(files);
    else $('.document-tools').prepend(files);
    sizeTitleBar();
  }
  syncSidebar();
  $('[data-command="focus"]').setAttribute('aria-pressed', String(!!prefs.focus));
  const themeButton = $('.status-actions [data-command="theme"]');
  themeButton.innerHTML = icon(theme === 'dark' ? 'moon' : theme === 'sepia' ? 'sun' : 'theme');
  themeButton.title = `切换主题（当前${THEME_LABELS[themeId] || (custom ? themeId.replace(/^(custom|builtin):/, '') : theme)}）`;
  $('.topbar [data-command="source"]').setAttribute('aria-pressed', String(sourceMode));
  document.body.classList.toggle('focus-mode', prefs.focus);
  document.body.classList.toggle('typewriter-mode', prefs.typewriter);
  document.body.classList.toggle('read-only', !!prefs.readOnly);
  document.body.classList.toggle('statusbar-hidden', prefs.statusBarVisible === false);
  document.body.classList.toggle('hide-toolbar', prefs.showEditorToolbar === false);
  document.body.classList.toggle('show-editor-toolbar', prefs.showEditorToolbar === true);
  document.body.classList.toggle('hide-word-count', prefs.alwaysShowWordCount === false);
  document.body.classList.toggle('hide-tab-bar', prefs.showTabs === false);
  document.body.classList.toggle('code-nowrap', prefs.codeAutoWrap === false);
  document.body.classList.toggle('indent-first-line', !!(prefs.firstLineIndent || prefs.indentFirstLine));
  const windowStyle = prefs.windowStyle === 'classic' ? 'classic' : 'seamless';
  document.body.classList.toggle('window-style-classic', windowStyle === 'classic');
  document.body.classList.toggle('window-style-seamless', windowStyle === 'seamless');
  document.documentElement.dataset.windowStyle = windowStyle;
  syncPrintPageCSS();
  setEditorDefaults({
    lineEnding: prefs.defaultLineEnding === 'crlf' ? 'crlf' : 'lf',
    autoPairBrackets: prefs.autoPairBrackets !== false,
    autoPairMarkdown: prefs.autoPairMarkdown === true,
    emojiAutocomplete: prefs.emojiAutocomplete !== false,
    indentSize: Number(prefs.indentSize) || 2,
    smartPunctuation: prefs.smartPunctuation,
    smartQuotes: !!prefs.smartQuotes,
    smartDashes: !!prefs.smartDashes,
    smartQuotesStyle: prefs.smartQuotesStyle || 'curly',
    codeShiftTabIndent: !!prefs.codeShiftTabIndent,
    showSourceOnFocus: !!prefs.showSourceOnFocus,
    prettyIndentation: !!prefs.prettyIndentation
  });
  document.body.classList.toggle('math-numbering', !!prefs.mathNumbering);
  // Syntax switches (Preferences → Markdown) are module-level parser options;
  // a change invalidates the block cache exactly like formula numbering does.
  if (setRenderPreferences({
    autoLinks: prefs.autoLinks, inlineMath: prefs.inlineMath, subscript: prefs.subscript, superscript: prefs.superscript,
    highlight: prefs.highlight, diagrams: prefs.diagrams, alertBlock: prefs.alertBlock,
    codeLineNumbers: !!prefs.codeLineNumbers,
    mathBrackets: prefs.mathBrackets !== false, mathCodeBlock: prefs.mathCodeBlock !== false,
    mathPhysics: !!prefs.mathPhysics, mathLegacyInline: !!prefs.mathLegacyInline, remapPunctuation: !!prefs.remapPunctuation, visibleBreak: !!prefs.visibleBreak,
    preserveSingleLineBreak: prefs.preserveSingleLineBreak, smartPunctuation: prefs.smartPunctuation
  })) {
    for (const doc of documents.values()) doc.editor.refreshRendered();
  }
  // Auto-numbering is now part of the rendered KaTeX tree (so `\ref` and the
  // HTML export agree with the screen). A preference change must therefore
  // invalidate the per-document block cache and refresh every open editor.
  if (setMathNumbering(!!prefs.mathNumbering)) {
    for (const doc of documents.values()) doc.editor.refreshRendered();
  }
  // The optional global image root is baked into every root-relative asset
  // URL, so changing it has to rebuild the blocks that carry one as well.
  if (setImageRootSetting(prefs.imageRoot || '')) {
    for (const doc of documents.values()) doc.editor.refreshRendered();
  }
  document.body.classList.toggle('heading-numbering', !!prefs.headingNumbering);
  document.body.classList.toggle('hide-formatbar', prefs.showFormatbar === false);
  const themeKey = theme;
  const themeUpdate = applyCustomTheme(themeId);
  const request = customThemeSeq;
  themeUpdate.then(() => {
    if (request !== customThemeSeq) return;
    return refreshDiagrams(document, themeKey);
  }).catch(error => notify(error.message, true));
  for (const doc of documents.values()) {
    doc.editor.setSpellcheck(!!(prefs.spellcheck || prefs.spellCheckWhileTyping));
    doc.editor.setReadOnly(!!prefs.readOnly);
    doc.editor.setAutoPair?.(prefs.autoPairBrackets !== false, prefs.autoPairMarkdown === true);
    doc.editor.setIndentSize?.(Number(prefs.indentSize) || 2);
    doc.editor.setShowSourceOnFocus?.(prefs.showSourceOnFocus === true);
  }
}
function syncPrintPageCSS() {
  const config = { ...defaultPdfExport(), ...(prefs?.pdfExport || {}) };
  const existing = document.getElementById('print-page-style');
  if (config.pageSize === 'css' && config.margins === 'css' && !config.landscape) {
    existing?.remove();
    return;
  }
  const margin = ({ css: '20mm 18mm', normal: '1in', narrow: '0.5in', wide: '1.5in' })[config.margins] || '20mm 18mm';
  const size = config.pageSize === 'css' ? '' : `size:${config.pageSize}${config.landscape ? ' landscape' : ''};`;
  let node = existing;
  if (!node) {
    node = document.createElement('style');
    node.id = 'print-page-style';
    document.head.append(node);
  }
  node.textContent = `@page{${size}margin:${margin};}`;
}
async function setPreferences(patch) {
  const next = { ...patch };
  if ('firstLineIndent' in next || 'indentFirstLine' in next) {
    const value = !!(next.firstLineIndent ?? next.indentFirstLine);
    next.firstLineIndent = value;
    next.indentFirstLine = value;
  }
  prefs = { ...prefs, ...next };
  applyPreferences();
  await api('settings', next);
}
const sidebarPreference = () => prefs?.uiMode === 'workbench' ? 'workbenchSidebarVisible' : 'sidebarVisible';
function syncSidebar() {
  const drawer = compactLayout.matches && compactSidebarOpen;
  const visible = compactLayout.matches ? drawer : !prefs?.focus && !!prefs?.[sidebarPreference()];
  const sidebar = $('#writing-sidebar');
  const toggle = $('.topbar [data-command="sidebar"]');
  toggle.setAttribute('aria-controls', sidebar.id);
  toggle.setAttribute('aria-expanded', String(visible));
  document.body.classList.toggle('sidebar-hidden', !visible);
  sidebar.inert = !visible;
  if (drawer) {
    sidebar.setAttribute('role', 'dialog');
    sidebar.setAttribute('aria-modal', 'true');
  } else {
    sidebar.removeAttribute('role');
    sidebar.removeAttribute('aria-modal');
  }
  $('.topbar').inert = drawer;
  $('.main-pane').inert = drawer;
  $('#welcome-actions').inert = drawer;
  $('#inspector').inert = drawer;
}
function setSidebarVisible(visible) {
  if (visible && prefs?.focus && !compactLayout.matches) {
    setPreferences({focus:false, [sidebarPreference()]:true}).catch(error => notify(error.message,true));
    return;
  }
  if (compactLayout.matches) {
    document.body.classList.add('drawer-animated');
    compactSidebarOpen = visible;
    syncSidebar();
    $(visible ? '.sidebar-tabs [aria-selected="true"]' : '.topbar [data-command="sidebar"]').focus();
    return;
  }
  const pane = $('.main-pane');
  const previousX = pane.getBoundingClientRect().left;
  // Applying the preference lays out the new width before the write to disk.
  setPreferences({ [sidebarPreference()]: visible }).catch(error => notify(error.message, true));
  const delta = previousX - pane.getBoundingClientRect().left;
  if (delta && !reduceMotion.matches) {
    pane.animate([{ transform: `translateX(${delta}px)` }, { transform: 'none' }], {
      duration: 240, easing: 'cubic-bezier(.18,.75,.24,1)'
    });
  }
}
function dismissCompactSidebar() {
  if (compactLayout.matches && compactSidebarOpen) setSidebarVisible(false);
}
compactLayout.addEventListener('change', () => {
  const inside = $('#writing-sidebar').contains(document.activeElement);
  document.body.classList.remove('drawer-animated');
  compactSidebarOpen = false;
  syncSidebar();
  if (current()) updateScrollEdge(current(), true);
  if (inside && $('#writing-sidebar').inert) $('.topbar [data-command="sidebar"]').focus();
});
systemDark.addEventListener('change', () => { if (prefs?.theme === 'system') applyPreferences(); });
function dialogContent(title, body) {
  // Any dialog that is not an external-change prompt takes over the screen.
  dialogPurpose = 'other';
  $('#dialog').style.removeProperty('--sheet-drag');
  $('#dialog-content').innerHTML = `<div class="sheet-grabber" aria-hidden="true"></div><div class="dialog-heading"><h2 id="dialog-title">${title}</h2><button class="icon-button" data-dismiss aria-label="关闭对话框">${icon('close')}</button></div>${body}`;
  translateDom($('#dialog-content'));
}
function showDialog(title, body, purpose = 'other') {
  if (purpose !== 'external') deferExternalPrompt();
  dialogContent(title, body);
  dialogPurpose = purpose;
  const node = $('#dialog');
  // Never throw when a queued prompt still owns the dialog: the newest content
  // wins and the prompt is put back in the queue instead of being lost.
  if (!node.open) node.showModal();
}
const flattenFiles = entries => entries.flatMap(entry => entry.children ? flattenFiles(entry.children) : [entry]);
// Typora's own file shortcuts: macOS uses ⌘⇧O for quick open and leaves folder
// opening to its menu item / sidebar button; Windows / Linux keep Ctrl+P for
// quick open and Ctrl+Shift+O for a folder.
const macDesktop = () => native && appPlatform === 'darwin';
// One palette for both files and actions: quicker than hunting through menus,
// and it doubles as a discoverable shortcut reference.
const paletteCommands = () => [
  ['新建文档', 'new', '文件', `${modKey}N`],
  ['新建窗口', 'new-window', '文件', `${modKey}⇧N`],
  ['打开文档…', 'open', '文件', `${modKey}O`],
  ['打开文件夹…', 'folder', '文件', macDesktop() ? '' : `${modKey}⇧O`],
  ['搜索文档…', 'folder-search', '文件', `${modKey}⇧F`],
  ['最近打开的文件…', 'recent-files', '文件', ''],
  ['命令面板 / 快速打开…', 'quick-open', '文件', macDesktop() ? `${modKey}⇧O` : `${modKey}P`],
  ['保存', 'save', '文件', `${modKey}S`],
  ['另存为…', 'save-as', '文件', `${modKey}⇧S`],
  ['导出…', 'export', '文件', `${modKey}⇧E`],
  ['重命名 / 移动…', 'rename', '文件', `${modKey}⇧R`],
  ['在文件夹中显示', 'reveal', '文件', ''],
  [`移到${trashName()}`, 'trash', '文件', ''],
  ['查看保存历史…', 'history', '文件', ''],
  ['重新打开已关闭文件', 'reopen-closed', '文件', `${modKey}⇧T`],
  ['查找与替换', 'find', '编辑', `${modKey}F`],
  ['复制为 Markdown', 'copy-markdown', '编辑', `${modKey}⇧C`],
  ['复制为 HTML', 'copy-html', '编辑', ''],
  ...(native ? [['复制选区为图片', 'copy-selection-image', '编辑', ''], ['留个续写提示', 'writing-note-add', '编辑', '']] : []),
  ['粘贴为纯文本', 'paste-plain', '编辑', `${modKey}⇧V`],
  ['粘贴并匹配样式', 'paste-match-style', '编辑', ''],
  ['复制图片内容', 'copy-image-content', '编辑', ''],
  ['立即检查文稿', 'spellcheck-document', '编辑', ''],
  ['清除格式', 'clear-format', '编辑', `${modKey}\\`],
  ['插入表格', 'table', '段落', `${modKey}T`],
  ['表格图形化编辑…', 'edit-table', '段落', ''],
  ['插入表情…', 'emoji', '编辑', ''],
  ['插入代码块', 'code', '段落', `${modKey}⇧K`],
  ['插入公式块', 'math', '段落', `${modKey}⇧M`],
  ['插入图表', 'diagram', '段落', `${modKey}Alt+D`],
  ['插入文内目录', 'toc', '段落', ''],
  ['插入图片…', 'image', '段落', ''],
  ['插入网络图片…', 'image-insert-online', '段落', ''],
  ['设置文档图片根目录…', 'image-root', '段落', ''],
  ['自动缩进选中代码', 'code-auto-indent-selected', '段落', ''],
  ['自动缩进整段代码', 'code-auto-indent-whole', '段落', ''],
  ['复制代码内容', 'code-copy-content', '段落', ''],
  ['重新加载所有图片', 'image-reload-all', '格式', ''],
  ['源码模式', 'source', '视图', `${modKey}/`],
  ['切换侧边栏', 'sidebar', '视图', `${modKey}⇧L`],
  ['切换布局（简洁写作 / 完整工作台）', 'toggle-ui', '视图', ''],
  ['大纲面板', 'panel-outline', '视图', ''],
  ['文件树面板', 'panel-files', '视图', ''],
  ['文章列表面板', 'panel-articles', '视图', ''],
  ['专注模式', 'focus', '视图', 'F8'],
  ['打字机模式', 'typewriter', '视图', 'F9'],
  ['切换主题', 'theme', '视图', ''],
  ['显示标签栏', 'toggle-tab-bar', '视图', ''],
  ['工具栏', 'toggle-editor-toolbar', '视图', ''],
  ['切换字数统计浮窗', 'word-count-popover', '视图', ''],
  ['切换大纲浮窗', 'outline-popover', '视图', ''],
  ['移到新窗口', 'move-tab-to-new-window', '窗口', ''],
  ['合并所有窗口', 'merge-all-windows', '窗口', ''],
  ['偏好设置…', 'settings', '视图', `${modKey},`],
  ['导出设置…', 'export-profiles', '文件', ''],
  ['文稿信息与章节折叠', 'inspect', '视图', ''],
  ...(native ? [['跨文稿搜索标题','heading-search','文件','']] : []),
  ['上移段落', 'paragraph-up', '段落', ''], ['下移段落', 'paragraph-down', '段落', ''],
  ['排版与发布', 'publish', '创作', ''],
  ['固定 / 取消固定标签', 'pin', '视图', ''],
  ['关闭其他标签', 'close-others', '视图', ''],
  ...(native ? [
    ['写作台 · 继续写作', 'desk', '文件', modKey + '⇧Y'],
    ['草稿箱', 'drafts', '文件', ''], ['放入草稿箱', 'park-draft', '文件', ''],
    ['收藏 / 取消收藏文稿', 'favorite', '文件', ''], ['全部续写提示', 'pending-notes', '文件', ''],
    ['图片与引用 · 反向链接与标签', 'resources', '文件', ''], ['写作统计 · 每日目标', 'writing-stats', '创作', ''],
    ['AI 写作助手', 'assistant', '创作', ''], ['设置 AI 写作助手', 'assistant-settings', '创作', '']
  ] : []),
  ['全部保存…', 'save-all', '文件', ''],
  ['关闭全部', 'close-all', '文件', ''],
  ['创建副本', 'duplicate', '文件', ''],
  ['移动到…', 'move-to', '文件', ''],
  ['文件信息…', 'file-info', '文件', ''],
  ['在文件树中显示', 'reveal-in-tree', '文件', ''],
  ['从磁盘重新加载', 'reload-from-disk', '文件', ''],
  ['使用说明', 'help', '帮助', '']
].map(([label, command, group, keys]) => ({ label, command, group, keys }));
const commandIcons = {
  desk: 'desk', publish: 'publish', resources: 'resources', 'writing-stats': 'stats', assistant: 'assistant', favorite: 'star', pin: 'pin',
  new: 'compose', 'new-window': 'plus', open: 'open', folder: 'folder', 'folder-search': 'search',
  'recent-files': 'file', save: 'save', 'save-as': 'filePlus', export: 'arrow', find: 'find', source: 'code',
  sidebar: 'panel', 'panel-outline': 'outline', help: 'help', settings: 'settings', focus: 'focus', theme: 'theme'
};
let quickIndex = 0;
const quickItems = () => [...document.querySelectorAll('#app > dialog#dialog #quick-results .quick-item')];
function highlightQuick() {
  const items = quickItems();
  quickIndex = Math.max(0, Math.min(items.length - 1, quickIndex));
  const input = $('#quick-filter');
  const previous = $('#quick-results .selected');
  const next = items[quickIndex];
  if (!next) { input.removeAttribute('aria-activedescendant'); return; }
  if (next === previous) return;
  const origin = indicatorOrigin(previous);
  previous?.classList.remove('selected');
  previous?.setAttribute('aria-selected', 'false');
  next.classList.add('selected');
  next.setAttribute('aria-selected', 'true');
  input.setAttribute('aria-activedescendant', next.id);
  next.scrollIntoView({ block: 'nearest' });
  slideIndicator(next, origin);
}
function quickOpenResults(query = '') {
  const node = $('#quick-results'); if (!node) return;
  const needle = query.trim().toLowerCase();
  const commands = paletteCommands().filter(c => !needle || c.label.toLowerCase().includes(needle) || c.group.includes(needle)).slice(0, 14);
  const files = quickFiles.filter(file => !needle || file.name.toLowerCase().includes(needle) || file.path.toLowerCase().includes(needle)).slice(0, 20);
  const rows = [
    ...commands.map(c => `<button class="quick-item" data-quick-command="${c.command}">${icon(commandIcons[c.command] || 'command')}<strong>${escapeHTML(c.label)}</strong><span>${escapeHTML(c.group)}${c.keys ? ` · ${escapeHTML(c.keys)}` : ''}</span></button>`),
    // An already-open document switches tabs; it must work with no folder open.
    ...files.map(file => file.id
      ? `<button class="quick-item" data-quick-document="${escapeHTML(file.id)}">${icon('file')}<strong>${escapeHTML(file.name)}</strong><span>已打开${file.path ? ` · ${escapeHTML(file.path)}` : ' · 未保存'}</span></button>`
      : `<button class="quick-item" data-quick-path="${escapeHTML(file.path)}">${icon('file')}<strong>${escapeHTML(file.name)}</strong><span>${file.recent ? '最近打开 · ' : ''}${escapeHTML(file.path)}</span></button>`)
  ];
  node.innerHTML = rows.length ? rows.join('') : '<div class="empty-state"><p>没有匹配项</p><small>输入命令名或文件名；打开文件夹后可以搜索全部 Markdown 文档。</small></div>';
  translateDom(node);
  quickItems().forEach((item, i) => {
    item.id = `quick-option-${i}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', 'false');
    item.tabIndex = -1;
  });
  quickIndex = 0;
  highlightQuick();
}
async function runQuickItem(element) {
  dismissCompactSidebar();
  try {
    if (element.dataset.quickDocument) activate(element.dataset.quickDocument, true);
    else if (element.dataset.quickPath) await openDocuments(await api('openPath', element.dataset.quickPath));
    else if (element.dataset.quickCommand) await runCommand(element.dataset.quickCommand);
  } catch (error) { notify(error.message, true); }
}
function collectTableCells() {
  const inputs = [...document.querySelectorAll('[data-cell]')];
  if (!pendingTable || !inputs.length) return;
  for (const input of inputs) {
    const [row, column] = input.dataset.cell.split('-').map(Number);
    pendingTable.table = setCell(pendingTable.table, row, column, input.value);
  }
}
function renderTableDialog() {
  if (!pendingTable) return;
  deferExternalPrompt();
  const table = pendingTable.table;
  const alignLabels = [['', '默认'], ['left', '左对齐'], ['center', '居中'], ['right', '右对齐']];
  const header = table.rows[0].map((cell, column) => `<th><input data-cell="0-${column}" value="${escapeHTML(cell)}" aria-label="表头第 ${column + 1} 列"><button class="table-cell-action" data-table-op="remove-column" data-index="${column}" ${table.aligns.length <= 1 ? 'disabled' : ''} aria-label="删除第 ${column + 1} 列">×</button></th>`).join('');
  const aligns = table.aligns.map((align, column) => `<td><select data-align="${column}" aria-label="第 ${column + 1} 列对齐">${alignLabels.map(([value, label]) => `<option value="${value}" ${align === (value || null) ? 'selected' : ''}>${label}</option>`).join('')}</select></td>`).join('');
  const rows = table.rows.slice(1).map((row, index) => `<tr><th>第 ${index + 1} 行</th>${row.map((cell, column) => `<td><input data-cell="${index + 1}-${column}" value="${escapeHTML(cell)}" aria-label="第 ${index + 1} 行第 ${column + 1} 列"></td>`).join('')}<td><button class="table-cell-action" data-table-op="remove-row" data-index="${index + 1}" aria-label="删除第 ${index + 1} 行">×</button></td></tr>`).join('');
  dialogContent('编辑表格', `<p class="dialog-description">修改单元格、增删行列或设置对齐；应用后只重写这段表格的 Markdown 源码。</p>
    <div class="table-editor-actions"><button data-table-op="add-row">＋ 添加行</button><button data-table-op="add-column">＋ 添加列</button></div>
    <div class="table-editor-scroll"><table class="table-editor"><thead><tr><th></th>${header}<th></th></tr><tr class="table-align-row"><th>对齐</th>${aligns}<th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="dialog-actions"><button data-table-op="cancel">取消</button><button class="primary" data-table-op="apply">应用更改</button></div>`);
}
// Typora's Paragraph → Table entries operate on the cell under the caret.
// Returns the table, the caret's rendered row (0 = header) and column.
function tableAtCaret() {
  const ed = current()?.editor;
  if (!ed) return null;
  const text = ed.text();
  const caret = ed.caretOffset();
  const found = parseTables(text).find(table => table.start <= caret && caret <= table.end);
  if (!found) return null;
  const source = text.slice(found.start, found.end);
  const rel = Math.min(Math.max(caret - found.start, 0), source.length);
  const lineStart = source.lastIndexOf('\n', rel - 1) + 1;
  const nextBreak = source.indexOf('\n', rel);
  const lineEnd = nextBreak < 0 ? source.length : nextBreak;
  const lineIndex = source.slice(0, lineStart).split('\n').length - 1;
  const line = source.slice(lineStart, lineEnd);
  const cells = tableCellRanges(line, { optionalOuterPipes: true });
  const caretInLine = rel - lineStart;
  let column = cells.findIndex(cell => caretInLine >= cell.from && caretInLine <= cell.to);
  if (column < 0) column = Math.max(0, cells.length - 1);
  const row = lineIndex <= 0 ? 0 : Math.max(1, lineIndex - 1);
  return { table: found, text: source, prefix: containerPrefix(line), row, column };
}
async function runTableCommand(command) {
  const ctx = tableAtCaret();
  if (!ctx) { notify('请先把光标移到表格内。', true); return; }
  const { table } = ctx;
  const row = ctx.row, col = ctx.column;
  const replace = next => current()?.editor.replaceRange(table.start, table.end, serializeTable(next, ctx.prefix));
  switch (command) {
    case 'table-row-above': replace(insertRow(table, Math.max(1, row))); break;
    case 'table-row-below': replace(insertRow(table, Math.max(1, row) + 1)); break;
    case 'table-row-delete':
      if (row < 1) { notify('无法删除表头行。', true); return; }
      replace(removeRow(table, row)); break;
    case 'table-col-before': replace(insertColumn(table, col)); break;
    case 'table-col-after': replace(insertColumn(table, col + 1)); break;
    case 'table-col-delete':
      if (table.aligns.length <= 1) { notify('表格至少需要保留一列。', true); return; }
      replace(removeColumn(table, col)); break;
    case 'table-row-up': replace(moveRow(table, row, row - 1)); break;
    case 'table-row-down': replace(moveRow(table, row, row + 1)); break;
    case 'table-col-left': replace(moveColumn(table, col, col - 1)); break;
    case 'table-col-right': replace(moveColumn(table, col, col + 1)); break;
    case 'table-copy': await api('writeClipboard', { text: serializeTable(table, ctx.prefix) }); notify('表格已复制为 Markdown'); break;
    case 'table-prettify': replace(table); break;
    case 'table-delete': current()?.editor.replaceRange(table.start, table.end, ''); break;
    default: return;
  }
}

const selectedSource = () => current()?.editor.selectedText() ?? '';
function tableOperation(op, index) {
  if (op === 'cancel') { pendingTable = null; $('#dialog').close(); return; }
  collectTableCells();
  if (!pendingTable) return;
  if (op === 'apply') {
    const { from, to, table } = pendingTable;
    current()?.editor.replaceRange(from, to, serializeTable(table));
    pendingTable = null;
    $('#dialog').close();
    return;
  }
  if (op === 'add-row') pendingTable.table = insertRow(pendingTable.table);
  if (op === 'remove-row') pendingTable.table = removeRow(pendingTable.table, index);
  if (op === 'add-column') pendingTable.table = insertColumn(pendingTable.table);
  if (op === 'remove-column') pendingTable.table = removeColumn(pendingTable.table, index);
  renderTableDialog();
}
// A destination containing spaces or parentheses is wrapped in angle brackets
// so CommonMark keeps it one destination.
const imageDestination = ref => /[\s()<>]/.test(ref) && !ref.startsWith('<') ? `<${ref.replace(/>/g, '%3E')}>` : ref;
const markdownImage = (alt, ref) => `![${alt}](${imageDestination(ref)})`;
function insertImage(file, doc = current()) {
  if (doc) return documentOperation(doc, () => insertImageNow(file, doc));
}
async function insertLocalImagesNow(doc = current()) {
  if (!doc) return;
  try {
    const result = await api('insertLocalImages', doc.id);
    const refs = Array.isArray(result?.refs) ? result.refs : [];
    if (result?.warnings?.length) notify(result.warnings.join('\n'), true);
    if (refs.length) {
      doc.editor.insert(refs.map(ref => markdownImage('图片', ref)).join('\n'));
      await flush(doc);
    }
  } catch (error) { notify(error.message, true); }
}
async function insertImageNow(file, doc) {
  try {
    let payload;
    if (file) {
      if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MB。');
      if (prefs.pasteWebP) file = await preparePastedImage(file, prefs.imageQuality);
      const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); });
      payload = { data, extension: file.type.split('/')[1].replace('jpeg', 'jpg') };
    }
    const relative = await api('insertImage', doc.id, payload);
    if (relative) {
      doc.editor.insert(markdownImage('图片', relative));
      await flush(doc);
    }
  } catch (error) { notify(error.message, true); }
}
const defaultPdfExport = () => ({ header: '', footer: '', pageNumbers: false, pageSize: 'css', landscape: false, margins: 'css' });
const pdfExportConfig = () => ({ ...defaultPdfExport(), ...(prefs?.pdfExport || {}) });
const pdfPresets = () => Array.isArray(prefs?.pdfPresets) ? prefs.pdfPresets : [];
const exportProfiles = () => Array.isArray(prefs?.exportProfiles) ? prefs.exportProfiles : [];

/** Read the PDF option fields, or fall back to the persisted last-used values. */
function currentPdfExport() {
  const root = $('#pdf-export-options');
  if (!root || !$('#dialog').open) return pdfExportConfig();
  return {
    header: $('#pdf-header')?.value || '',
    footer: $('#pdf-footer')?.value || '',
    pageNumbers: !!$('#pdf-page-numbers')?.checked,
    pageSize: $('#pdf-page-size')?.value || 'css',
    landscape: !!$('#pdf-landscape')?.checked,
    margins: $('#pdf-margins')?.value || 'css'
  };
}

const pdfPresetSelectOptions = selected => ['<option value="">自定义</option>', ...pdfPresets().map((preset, index) => `<option value="${index}" ${preset.name === selected ? 'selected' : ''}>${escapeHTML(preset.name)}</option>`)].join('');

function pdfExportOptionsHTML(config = pdfExportConfig()) {
  const pageSizes = [['css', '跟随打印样式（A4）'], ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['A6', 'A6'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['Tabloid', 'Tabloid'], ['Ledger', 'Ledger']];
  const margins = [['css', '与打印样式一致（20 / 18 mm）'], ['normal', '常规（1 in）'], ['narrow', '窄（0.5 in）'], ['wide', '宽（1.5 in）']];
  return `<div class="pdf-export-options" id="pdf-export-options">
    <div class="pdf-export-heading"><strong>PDF 选项</strong><span>页眉页脚按纯文本处理；可用 \${pageNo}、\${pageCount} 或 \${totalPages} 插入页码。留空并使用“跟随打印样式”时保持原有默认输出。</span></div>
    <label class="pdf-wide">预设<select id="pdf-preset-select">${pdfPresetSelectOptions('')}</select></label>
    <div class="pdf-grid">
      <label>页眉<input id="pdf-header" type="text" maxlength="500" value="${escapeHTML(config.header || '')}" placeholder="例如：\${pageNo} / \${pageCount}"></label>
      <label>页脚<input id="pdf-footer" type="text" maxlength="500" value="${escapeHTML(config.footer || '')}" placeholder="例如：第 \${pageNo} 页"></label>
      <label>纸张尺寸<select id="pdf-page-size">${pageSizes.map(([value, label]) => `<option value="${value}" ${config.pageSize === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label>页边距<select id="pdf-margins">${margins.map(([value, label]) => `<option value="${value}" ${config.margins === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    </div>
    <label class="checkbox-label"><span>显示页码（页脚没有页码占位符时自动追加 \${pageNo} / \${pageCount}）</span><input id="pdf-page-numbers" type="checkbox" ${config.pageNumbers ? 'checked' : ''}></label>
    <label class="checkbox-label"><span>横向纸张</span><input id="pdf-landscape" type="checkbox" ${config.landscape ? 'checked' : ''}></label>
    <div class="pdf-preset-row"><input id="pdf-preset-name" type="text" maxlength="40" placeholder="预设名称"><button type="button" data-pdf-preset-action="save">保存预设</button><button type="button" data-pdf-preset-action="delete">删除预设</button><button type="button" data-pdf-preset-action="reset">恢复默认</button></div>
  </div>`;
}

function refreshPdfPresetSelect(selected = '') {
  const select = $('#pdf-preset-select');
  if (select) {
    select.innerHTML = pdfPresetSelectOptions(selected);
    translateDom(select);
  }
}

/** Fill the PDF form from one saved preset; keeping the name lets «保存预设» replace it. */
function applyPdfPreset(index) {
  if (index === '' || index === undefined || index === null) return;
  const preset = pdfPresets()[Number(index)];
  if (!preset) return;
  $('#pdf-header').value = preset.header || '';
  $('#pdf-footer').value = preset.footer || '';
  $('#pdf-page-numbers').checked = !!preset.pageNumbers;
  $('#pdf-page-size').value = preset.pageSize || 'css';
  $('#pdf-landscape').checked = !!preset.landscape;
  $('#pdf-margins').value = preset.margins || 'css';
  $('#pdf-preset-name').value = preset.name;
}

async function savePdfPreset() {
  const name = ($('#pdf-preset-name')?.value || '').trim();
  if (!name) { notify('请先填写预设名称。', true); return; }
  const config = currentPdfExport();
  const next = pdfPresets().filter(preset => preset.name.toLowerCase() !== name.toLowerCase());
  next.unshift({ name, ...config });
  const bounded = next.slice(0, 20);
  try {
    const saved = await api('settings', { pdfPresets: bounded });
    syncPdfSettings(prefs, saved);
    refreshPdfPresetSelect(name);
    $('#pdf-preset-name').value = name;
    notify(`已保存 PDF 预设：${name}`);
  } catch (error) { notify(error.message, true); }
}

async function deletePdfPreset() {
  const selected = $('#pdf-preset-select');
  if (!selected || selected.value === '') { notify('请先选择一个预设。', true); return; }
  const preset = pdfPresets()[Number(selected.value)];
  if (!preset) { notify('请先选择一个预设。', true); return; }
  try {
    const saved = await api('settings', { pdfPresets: pdfPresets().filter(entry => entry.name !== preset.name) });
    syncPdfSettings(prefs, saved);
    refreshPdfPresetSelect('');
    $('#pdf-preset-name').value = '';
    notify(`已删除 PDF 预设：${preset.name}`);
  } catch (error) { notify(error.message, true); }
}

const EXPORT_PROFILE_FORMATS = [
  ['pdf', 'PDF'], ['html', 'HTML'], ['html-unstyled', 'HTML (无样式)'], ['png', '图片 PNG'],
  ['docx', 'Word (.docx)'], ['odt', 'OpenOffice (.odt)'], ['epub', 'EPUB'], ['tex', 'LaTeX'],
  ['rst', 'reStructuredText'], ['rtf', 'RTF'], ['mediawiki', 'MediaWiki'], ['textile', 'Textile'],
  ['opml', 'OPML'], ['custom', '自定义命令']
];
const profileFormatLabel = value => EXPORT_PROFILE_FORMATS.find(([id]) => id === value)?.[1] || value;
const newExportProfileId = () => `export-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
let editingExportProfileId = null;

function exportProfileThemeOptions() {
  return [
    ['', '跟随当前主题'], ['light', '浅色'], ['dark', '深色'], ['sepia', '纸张'],
    ...BUILTIN_THEMES,
    ...customThemes.map(name => [`custom:${name}`, `自定义 · ${name.replace(/\.css$/i, '')}`])
  ];
}

function readExportProfileForm() {
  const form = $('#export-profile-form');
  if (!form) return null;
  const field = name => form.querySelector(`[name="${name}"]`);
  const value = name => String(field(name)?.value || '');
  return {
    id: form.dataset.profileId || newExportProfileId(),
    name: value('name').trim(),
    format: field('format')?.value || 'pdf',
    theme: field('theme')?.value || '',
    pdf: {
      header: field('pdfHeader')?.value || '',
      footer: field('pdfFooter')?.value || '',
      pageNumbers: !!field('pdfPageNumbers')?.checked,
      pageSize: field('pdfPageSize')?.value || 'css',
      landscape: !!field('pdfLandscape')?.checked,
      margins: field('pdfMargins')?.value || 'css'
    },
    extraArgs: value('extraArgs'),
    customCommand: value('customCommand').trim(),
    appendHead: value('appendHead'),
    appendBody: value('appendBody'),
    afterExport: field('afterExport')?.value || 'inherit'
  };
}

function renderExportProfilesDialog(selectedId = editingExportProfileId) {
  const root = $('#export-profiles-dialog');
  if (!root) return;
  const profiles = exportProfiles();
  if (selectedId && !profiles.some(profile => profile.id === selectedId)) selectedId = profiles[0]?.id || null;
  if (!selectedId && profiles.length) selectedId = profiles[0].id;
  editingExportProfileId = selectedId;
  const profile = profiles.find(entry => entry.id === selectedId) || null;
  const pageSizes = [['css', '跟随打印样式（A4）'], ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['A6', 'A6'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['Tabloid', 'Tabloid'], ['Ledger', 'Ledger']];
  const margins = [['css', '与打印样式一致（20 / 18 mm）'], ['normal', '常规（1 in）'], ['narrow', '窄（0.5 in）'], ['wide', '宽（1.5 in）']];
  const themeOptions = exportProfileThemeOptions();
  if (profile?.theme && !themeOptions.some(([value]) => value === profile.theme)) {
    themeOptions.push([profile.theme, profile.theme]);
  }
  const pdf = profile ? { ...defaultPdfExport(), ...(profile.pdf || {}) } : defaultPdfExport();
  const list = profiles.length
    ? profiles.map(entry => `<button type="button" role="option" aria-selected="${entry.id === selectedId}" class="export-profile-item${entry.id === selectedId ? ' selected' : ''}" data-profile-select="${escapeHTML(entry.id)}"><strong>${escapeHTML(entry.name)}</strong><span>${escapeHTML(profileFormatLabel(entry.format))}</span></button>`).join('')
    : '<p class="dialog-description">还没有导出配置。点击“新建”创建。</p>';
  const form = profile
    ? `<form class="export-profile-form" id="export-profile-form" data-profile-id="${escapeHTML(profile.id)}">
      <label>名称<input name="name" type="text" maxlength="40" value="${escapeHTML(profile.name || '')}" required></label>
      <div class="export-profile-grid">
        <label>目标格式<select name="format">${EXPORT_PROFILE_FORMATS.map(([value, label]) => `<option value="${value}" ${profile.format === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</select></label>
        <label>主题<select name="theme">${themeOptions.map(([value, label]) => `<option value="${escapeHTML(value)}" ${(profile.theme || '') === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</select></label>
      </div>
      <fieldset class="export-profile-pdf"><legend>PDF 选项</legend>
        <div class="export-profile-grid">
          <label>页眉<input name="pdfHeader" type="text" maxlength="500" value="${escapeHTML(pdf.header || '')}" placeholder="例如：\${pageNo} / \${pageCount}"></label>
          <label>页脚<input name="pdfFooter" type="text" maxlength="500" value="${escapeHTML(pdf.footer || '')}" placeholder="例如：第 \${pageNo} 页"></label>
          <label>纸张尺寸<select name="pdfPageSize">${pageSizes.map(([value, label]) => `<option value="${value}" ${pdf.pageSize === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</select></label>
          <label>页边距<select name="pdfMargins">${margins.map(([value, label]) => `<option value="${value}" ${pdf.margins === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</select></label>
        </div>
        <div class="export-profile-checks">
          <label class="checkbox-label"><span>显示页码</span><input name="pdfPageNumbers" type="checkbox" ${pdf.pageNumbers ? 'checked' : ''}></label>
          <label class="checkbox-label"><span>横向纸张</span><input name="pdfLandscape" type="checkbox" ${pdf.landscape ? 'checked' : ''}></label>
        </div>
      </fieldset>
      <label>HTML 头部追加<textarea name="appendHead" rows="2" placeholder="在 <head /> 中添加">${escapeHTML(profile.appendHead || '')}</textarea></label>
      <label>HTML 尾部追加<textarea name="appendBody" rows="2" placeholder="在 <body /> 中添加">${escapeHTML(profile.appendBody || '')}</textarea></label>
      <label>Pandoc 额外参数<textarea name="extraArgs" rows="2" placeholder="自定义参数，例如 --metadata title=&quot;报告&quot;">${escapeHTML(profile.extraArgs || '')}</textarea></label>
      <label>自定义命令<textarea name="customCommand" rows="2" placeholder="\${currentPath} / \${outputPath} / \${title}">${escapeHTML(profile.customCommand || '')}</textarea></label>
      <label>导出后动作<select name="afterExport">
        ${[['inherit', '沿用全局设置'], ['none', '不执行操作'], ['reveal', '打开导出文件所在目录'], ['open', '打开导出文件']].map(([value, label]) => `<option value="${value}" ${(profile.afterExport || 'inherit') === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}
      </select></label>
      <div class="dialog-actions"><button type="button" data-profile-action="save">保存配置</button><button type="button" class="primary" data-profile-action="export">使用此配置导出</button></div>
    </form>`
    : '<div class="empty-state"><p>还没有导出配置</p><small>点击左侧“新建”添加一个导出配置。</small></div>';
  root.innerHTML = `<div class="export-profiles-layout">
    <aside class="export-profiles-side">
      <div class="export-profiles-actions"><button type="button" data-profile-action="new">新建</button><button type="button" data-profile-action="duplicate" ${profile ? '' : 'disabled'}>复制</button><button type="button" data-profile-action="delete" ${profile ? '' : 'disabled'}>删除</button></div>
      <div class="export-profile-list" role="listbox" aria-label="导出配置">${list}</div>
    </aside>
    <div class="export-profiles-main">${form}</div>
  </div>`;
  translateDom(root);
}

let exportProfileActionQueue = Promise.resolve();
function queueExportProfileAction(action) {
  const run = exportProfileActionQueue.catch(() => {}).then(action);
  exportProfileActionQueue = run.catch(() => {});
  return run;
}

async function persistExportProfiles(next, selectedId) {
  const saved = await api('settings', { exportProfiles: next });
  syncPdfSettings(prefs, saved);
  editingExportProfileId = selectedId;
  return saved;
}

/** Update one profile's list entry in place without rebuilding the form DOM. */
function syncExportProfileListEntry(profile) {
  const root = $('#export-profiles-dialog');
  if (!root) return;
  const list = root.querySelector('.export-profile-list');
  if (!list) return;
  list.querySelector('.dialog-description')?.remove();
  let item = list.querySelector(`[data-profile-select="${CSS.escape(profile.id)}"]`);
  if (!item) {
    item = document.createElement('button');
    item.type = 'button';
    item.className = 'export-profile-item';
    item.setAttribute('role', 'option');
    item.dataset.profileSelect = profile.id;
    item.innerHTML = '<strong></strong><span></span>';
    list.append(item);
  }
  item.classList.add('selected');
  item.setAttribute('aria-selected', 'true');
  item.querySelector('strong').textContent = localizeText(profile.name);
  item.querySelector('span').textContent = localizeText(profileFormatLabel(profile.format));
  for (const other of list.querySelectorAll('.export-profile-item')) {
    if (other === item) continue;
    other.classList.remove('selected');
    other.setAttribute('aria-selected', 'false');
  }
}

function syncExportProfileForm(profile, submittedName = null) {
  const form = $('#export-profile-form');
  if (!form) return;
  form.dataset.profileId = profile.id;
  const nameInput = form.querySelector('[name="name"]');
  if (nameInput) {
    const value = nameInput.value.trim();
    // Only adopt a normalized name while the field still holds what was
    // submitted; typing during the save round-trip must never be clobbered.
    if (submittedName !== null) {
      if (value === String(submittedName).trim() && value !== profile.name) nameInput.value = profile.name;
    } else if (value !== profile.name) nameInput.value = profile.name;
  }
}

async function openExportProfilesNow(selectedId = null) {
  customThemes = await api('listThemes').catch(() => customThemes);
  const latest = await api('settings').catch(() => null);
  if (latest) syncPdfSettings(prefs, latest);
  const profiles = exportProfiles();
  editingExportProfileId = selectedId && profiles.some(profile => profile.id === selectedId)
    ? selectedId : (profiles[0]?.id || null);
  showDialog('导出设置', '<div id="export-profiles-dialog" class="export-profiles-dialog"></div>');
  renderExportProfilesDialog(editingExportProfileId);
}

async function createNewExportProfile() {
  const profiles = exportProfiles();
  const names = new Set(profiles.map(profile => profile.name.toLowerCase()));
  const stem = activeUiLanguage() === 'en' ? 'Export Profile' : '导出配置';
  let index = 1;
  while (names.has(`${stem} ${index}`.toLowerCase())) index++;
  const name = `${stem} ${index}`;
  const profile = {
    id: newExportProfileId(), name, format: 'pdf', theme: '',
    pdf: defaultPdfExport(), extraArgs: '', customCommand: '',
    appendHead: '', appendBody: '', afterExport: 'inherit'
  };
  try {
    await persistExportProfiles([...profiles, profile], profile.id);
    renderExportProfilesDialog(profile.id);
    notify(`已新建导出配置：${name}`);
  } catch (error) { notify(error.message, true); }
}

async function duplicateExportProfile() {
  const current = readExportProfileForm();
  if (!current?.name) { notify('请先选择一个导出配置。', true); return; }
  const profiles = exportProfiles();
  const names = new Set(profiles.map(profile => profile.name.toLowerCase()));
  const base = `${current.name}${activeUiLanguage() === 'en' ? ' Copy' : ' 副本'}`.slice(0, 40);
  let name = base;
  let suffix = 2;
  while (names.has(name.toLowerCase())) name = `${base.slice(0, 36 - String(suffix).length)} ${suffix++}`.slice(0, 40);
  const copy = {
    ...current,
    id: newExportProfileId(),
    name,
    pdf: { ...defaultPdfExport(), ...(current.pdf || {}) }
  };
  try {
    await persistExportProfiles([...profiles, copy], copy.id);
    renderExportProfilesDialog(copy.id);
    notify(`已复制导出配置：${name}`);
  } catch (error) { notify(error.message, true); }
}

async function deleteExportProfile() {
  const current = readExportProfileForm();
  const id = current?.id || editingExportProfileId;
  if (!id) { notify('请先选择一个导出配置。', true); return; }
  const profiles = exportProfiles();
  const target = profiles.find(profile => profile.id === id);
  if (!target) return;
  const next = profiles.filter(profile => profile.id !== id);
  try {
    await persistExportProfiles(next, next[0]?.id || null);
    renderExportProfilesDialog(next[0]?.id || null);
    notify(`已删除导出配置：${target.name}`);
  } catch (error) { notify(error.message, true); }
}

async function saveExportProfileFromForm({ silent = false } = {}) {
  const current = readExportProfileForm();
  if (!current) return null;
  if (!current.name) { notify('导出配置名称不能为空。', true); return null; }
  const profiles = exportProfiles();
  const index = profiles.findIndex(profile => profile.id === current.id);
  const next = profiles.slice();
  if (index >= 0) next[index] = current;
  else next.push(current);
  try {
    const saved = await persistExportProfiles(next, current.id);
    const stored = (Array.isArray(saved?.exportProfiles) ? saved.exportProfiles : exportProfiles())
      .find(profile => profile.id === current.id);
    if (stored) {
      syncExportProfileListEntry(stored);
      syncExportProfileForm(stored, current.name);
    }
    if (!silent) notify(`已保存导出配置：${stored?.name || current.name}`);
    return stored || null;
  } catch (error) {
    notify(error.message, true);
    return null;
  }
}

async function exportWithProfileForm() {
  const profile = await saveExportProfileFromForm({ silent: true });
  if (!profile) return;
  const format = profile.format || 'pdf';
  if ($('#dialog').open) $('#dialog').close();
  await exportDocument(format, { profile });
}

const resolveExportThemeId = value => {
  const configured = typeof value === 'string' && value.trim() ? value.trim() : prefs?.theme;
  if (configured === 'system') return activeThemeId();
  if (THEME_IDS.has(configured) || String(configured).startsWith('custom:')) return configured;
  return activeThemeId();
};

/**
 * Render one export with a profile theme without changing the user's live
 * preference: the linked theme style sheet and data-theme are swapped only for
 * the duration of building the self-contained HTML, then restored.
 */
async function withExportTheme(themeValue, task) {
  const explicit = typeof themeValue === 'string' && themeValue.trim();
  if (!explicit) return task();
  const targetTheme = resolveExportThemeId(explicit);
  if (targetTheme === activeThemeId()) return task();
  let linkedCss = null;
  if (isLinkedTheme(targetTheme)) {
    try { linkedCss = await api('readTheme', targetTheme); } catch { return task(); }
  }
  const existing = document.getElementById('custom-theme');
  const previousCss = existing ? existing.textContent : null;
  const previousConnected = !!existing;
  const root = document.documentElement;
  const previousTheme = root.dataset.theme;
  const previousCustom = root.hasAttribute('data-custom-theme');
  try {
    if (linkedCss !== null) {
      const node = existing || Object.assign(document.createElement('style'), { id: 'custom-theme' });
      node.textContent = linkedCss;
      if (!node.isConnected) document.head.append(node);
    } else if (existing) existing.remove();
    root.dataset.theme = isLinkedTheme(targetTheme) ? (isDarkThemeId(targetTheme) ? 'dark' : 'light') : (isDarkThemeId(targetTheme) ? 'dark' : targetTheme);
    root.toggleAttribute('data-custom-theme', isLinkedTheme(targetTheme));
    return await task();
  } finally {
    const node = document.getElementById('custom-theme');
    if (previousConnected) {
      if (node) node.textContent = previousCss ?? '';
      else {
        const restored = Object.assign(document.createElement('style'), { id: 'custom-theme' });
        restored.textContent = previousCss ?? '';
        document.head.append(restored);
      }
    } else if (node) node.remove();
    if (previousTheme === undefined) delete root.dataset.theme;
    else root.dataset.theme = previousTheme;
    root.toggleAttribute('data-custom-theme', previousCustom);
  }
}

let shortcutDefinitions = null;

function shortcutsDialogHTML() {
  const defs = shortcutDefinitions || [];
  const overrides = prefs?.customShortcuts && typeof prefs.customShortcuts === 'object' ? prefs.customShortcuts : {};
  const rows = defs.map(def => {
    const overridden = Object.prototype.hasOwnProperty.call(overrides, def.id);
    const current = overridden ? overrides[def.id] : (def.default || '');
    const unbound = overridden && overrides[def.id] === '';
    return `<div class="shortcut-row" data-shortcut-row="${escapeHTML(def.id)}">
      <span class="shortcut-label">${escapeHTML(def.label)}<small>${escapeHTML(def.group || '')}</small></span>
      <code class="shortcut-default" title="默认快捷键">${escapeHTML(def.default || '未设置')}</code>
      <input type="text" data-shortcut-input="${escapeHTML(def.id)}" data-default="${escapeHTML(def.default || '')}" value="${escapeHTML(current)}" placeholder="${escapeHTML(def.default || '输入快捷键')}" aria-label="${escapeHTML(def.label)} 快捷键" data-unbound="${unbound}">
      <button type="button" data-shortcut-reset="${escapeHTML(def.id)}">重置</button>
    </div>`;
  }).join('');
  return `<div id="shortcuts-dialog" class="shortcuts-dialog">
    <p class="dialog-description">可直接输入 Electron 快捷键（如 CmdOrCtrl+Shift+B），或在输入框内按下组合键捕获；清空并保存可解除绑定。</p>
    <p id="shortcuts-conflicts" class="shortcut-conflicts" role="alert" hidden></p>
    <div class="shortcut-list">${rows}</div>
    <div class="dialog-actions"><button type="button" data-shortcut-action="reset-all">恢复全部默认</button><button type="button" class="primary" data-shortcut-action="save">保存快捷键</button></div>
  </div>`;
}

async function openShortcutsNow() {
  const latest = await api('settings').catch(() => null);
  if (latest) syncPdfSettings(prefs, latest);
  if (!Array.isArray(shortcutDefinitions)) shortcutDefinitions = await api('shortcutDefinitions').catch(() => []);
  showDialog('自定义快捷键', shortcutsDialogHTML());
}

function collectShortcutOverrides() {
  const map = {};
  for (const input of document.querySelectorAll('#shortcuts-dialog [data-shortcut-input]')) {
    const id = input.dataset.shortcutInput;
    const base = input.dataset.default || '';
    const value = input.value.trim();
    if (value === base) continue;
    map[id] = value;
  }
  return map;
}

async function saveShortcutOverrides() {
  const map = collectShortcutOverrides();
  const status = $('#shortcuts-conflicts');
  try {
    const saved = await api('settings', { customShortcuts: map });
    prefs = { ...prefs, customShortcuts: saved?.customShortcuts && typeof saved.customShortcuts === 'object' ? saved.customShortcuts : map };
    if (status) { status.hidden = true; status.textContent = ''; }
    if ($('#dialog').open) $('#dialog').close();
    notify('快捷键已保存。');
  } catch (error) {
    if (status) { status.hidden = false; status.textContent = error.message; }
    notify(error.message, true);
  }
}

async function resetShortcutOverride(id) {
  const map = collectShortcutOverrides();
  delete map[id];
  try {
    const saved = await api('settings', { customShortcuts: map });
    prefs = { ...prefs, customShortcuts: saved?.customShortcuts && typeof saved.customShortcuts === 'object' ? saved.customShortcuts : map };
    const input = document.querySelector(`#shortcuts-dialog [data-shortcut-input="${CSS.escape(id)}"]`);
    if (input) {
      input.value = input.dataset.default || '';
      input.dataset.unbound = 'false';
      const status = $('#shortcuts-conflicts');
      if (status) { status.hidden = true; status.textContent = ''; }
    }
    notify('已重置该快捷键。');
  } catch (error) {
    const status = $('#shortcuts-conflicts');
    if (status) { status.hidden = false; status.textContent = error.message; }
    notify(error.message, true);
  }
}

async function resetAllShortcutOverrides() {
  try {
    const saved = await api('settings', { customShortcuts: {} });
    prefs = { ...prefs, customShortcuts: saved?.customShortcuts && typeof saved.customShortcuts === 'object' ? saved.customShortcuts : {} };
    for (const input of document.querySelectorAll('#shortcuts-dialog [data-shortcut-input]')) {
      input.value = input.dataset.default || '';
      input.dataset.unbound = 'false';
    }
    const status = $('#shortcuts-conflicts');
    if (status) { status.hidden = true; status.textContent = ''; }
    notify('已恢复全部默认快捷键。');
  } catch (error) {
    const status = $('#shortcuts-conflicts');
    if (status) { status.hidden = false; status.textContent = error.message; }
    notify(error.message, true);
  }
}

function exportCSS() {
  const chromeRule = /\.(?:code-copy|table-column-resizer)\b/;
  return [...document.styleSheets].flatMap(sheet => { try { return [...sheet.cssRules].filter(rule => !chromeRule.test(rule.selectorText || '')).map(rule => rule.cssText); } catch { return []; } }).join('\n');
}
function pngRequest(name, target, css = exportCSS()) {
  const width = Math.round((Number(prefs.lineWidth) || 860) + 96);
  // A Typora theme paints its paper on #write/body, which the loader scopes
  // to .prose. Use that computed paper for the capture background so the
  // PNG margins match the themed document instead of the app chrome.
  const pagePaper = getComputedStyle(target).backgroundColor;
  const background = pagePaper && pagePaper !== 'rgba(0, 0, 0, 0)' && pagePaper !== 'transparent'
    ? pagePaper
    : (getComputedStyle(document.body).backgroundColor || '#ffffff');
  return {
    html: pngHTML(name, target.innerHTML, css, {
      width, background,
      theme: document.documentElement.dataset.theme || 'light',
      ui: document.documentElement.dataset.ui || 'typora',
      headingNumbering: !!prefs.headingNumbering
    }),
    width,
    pixelRatio: window.devicePixelRatio || 1
  };
}

async function exportDocument(format, options = {}) {
  const doc = current(); if (!doc) return;
  doc.editor.commitActiveCell();
  const source = doc.content, name = displayName(doc);
  let profile = null;
  if (options.profile && typeof options.profile === 'object') profile = options.profile;
  else if (options.profileId) {
    profile = exportProfiles().find(entry => entry.id === options.profileId) || null;
    if (!profile) {
      const latest = await api('settings').catch(() => null);
      if (latest) syncPdfSettings(prefs, latest);
      profile = exportProfiles().find(entry => entry.id === options.profileId) || null;
    }
  }
  const pdfConfig = format === 'pdf'
    ? (profile ? { ...defaultPdfExport(), ...(profile.pdf || {}) } : currentPdfExport())
    : null;
  await flush(doc);
  if (format === 'zip') {
    const result = await api('exportDocument', doc.id, format, { previous: !!options.previous, overwrite: !!options.overwrite });
    if (result) notify(`已导出：${result}`, false, result);
    return;
  }
  if (format === 'custom') {
    const payload = { previous: !!options.previous, overwrite: !!options.overwrite };
    if (profile) { payload.profileId = profile.id; payload.profile = profile; }
    else if (options.profileId) payload.profileId = options.profileId;
    const result = await api('exportDocument', doc.id, format, payload);
    const exportedPath = typeof result === 'string' ? result : result?.path;
    if (exportedPath) notify(`已导出：${exportedPath}`, false, exportedPath);
    return;
  }
  // `chrome: false` drops the editor-only affordances (code copy buttons,
  // front-matter / alert decorations) so the serialized HTML and the printed
  // PDF carry the document body only.
  // Every language the document fences must be registered before the export is
  // serialised, otherwise a lazily loaded language would export unstyled.
  await ensureRenderers(source);
  const target = $('#print-document');
  let request = {};
  await withExportTheme(profile?.theme, async () => {
    target.innerHTML = renderMarkdown(source, doc.id, { chrome: false, mathNumbering: !!prefs.mathNumbering });
    await renderDiagrams(target);
    await document.fonts.ready;
    await Promise.all([...target.querySelectorAll('img')].map(img => { img.loading = 'eager'; return img.decode().catch(() => {}); }));

    let built = {};
    if (format === 'html' || format === 'png') {
      // Editor-only affordances have no meaning in a shared file: drop the copy
      // button and column-resize rules from the inlined stylesheet, so an export
      // carries neither the button nor a trace of it.
      const css = exportCSS();
      if (format === 'html') {
        const theme = document.documentElement.dataset.theme || 'light';
        built = { html: styledHTML(name, target.innerHTML, css, profile ? { theme } : {}) };
      } else built = pngRequest(name, target, css);
    } else if (format === 'html-unstyled') {
      built = { html: unstyledHTML(name, target) };
    } else if (format === 'pdf') {
      const css = exportCSS();
      built = {
        pdf: pdfConfig,
        html: printHTML(name, target.innerHTML, css, {
          theme: document.documentElement.dataset.theme || 'light',
          ui: document.documentElement.dataset.ui || 'typora',
          headingNumbering: !!prefs.headingNumbering
        })
      };
    }
    request = built;
  });

  if (options.previous) request.previous = true;
  if (options.overwrite) request.overwrite = true;
  if (profile) { request.profileId = profile.id; request.profile = profile; }
  else if (options.profileId) request.profileId = options.profileId;
  const result = await api('exportDocument', doc.id, format, request);
  const exportedPath = typeof result === 'string' ? result : result?.path;
  if (exportedPath) {
    // Remembering the last successful configuration makes the next export
    // repeatable, but only after the save succeeded: cancelling the dialog must
    // not change a preset or another document's defaults.
    if (format === 'pdf' && !profile) {
      try { const saved = await api('settings', { pdfExport: pdfConfig }); syncPdfSettings(prefs, saved); } catch { /* the file is already saved */ }
    }
    notify(`已导出：${exportedPath}`, false, exportedPath);
  }
}
async function exportWithPrevious(overwrite) {
  const last = await api('lastExport');
  if (!last?.format) { notify('还没有可重复的导出。请先导出一次。', true); return; }
  const latest = await api('settings').catch(() => null);
  if (latest) syncPdfSettings(prefs, latest);
  await exportDocument(last.format, { previous: true, overwrite: !!overwrite, profileId: last.profileId || undefined });
}
async function printDocumentNow() {
  const doc = current(); if (!doc) return;
  doc.editor.commitActiveCell();
  const source = doc.content;
  await flush(doc);
  await ensureRenderers(source);
  const target = $('#print-document');
  target.innerHTML = renderMarkdown(source, doc.id, { chrome: false, mathNumbering: !!prefs.mathNumbering });
  await renderDiagrams(target);
  await document.fonts.ready;
  window.print();
}
// ── Image tools (Format → 图像) ───────────────────────────────────────────
const imageMarkdownPattern = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const imageHtmlPattern = /<img\b[^>]*>/gi;
const attrValue = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"|\\b${name}\\s*=\\s*'([^']*)'`, 'i').exec(tag)?.slice(1).find(Boolean) || '';
function imageMatchesIn(text) {
  const matches = [];
  for (const match of text.matchAll(imageMarkdownPattern)) {
    matches.push({ kind: 'markdown', start: match.index, end: match.index + match[0].length, src: match[2], alt: match[1] });
  }
  for (const match of text.matchAll(imageHtmlPattern)) {
    const src = attrValue(match[0], 'src');
    if (src) matches.push({ kind: 'html', start: match.index, end: match.index + match[0].length, src, alt: attrValue(match[0], 'alt') });
  }
  return matches.sort((a, b) => a.start - b.start);
}
function imageAtCaret() {
  const ed = current()?.editor;
  if (!ed) return null;
  const text = ed.text(); const caret = ed.caretOffset();
  const matches = imageMatchesIn(text);
  return matches.find(match => caret >= match.start && caret <= match.end) || null;
}
function imageTarget(useContextMenu = false) {
  if (useContextMenu && imageContext && imageContext.id === activeId) return { src: imageContext.src, alt: imageContext.alt, imageRoot: imageContext.imageRoot, fromContext: true };
  const match = imageAtCaret();
  if (match) return { ...match, imageRoot: null };
  if (imageContext && imageContext.id === activeId) return { src: imageContext.src, alt: imageContext.alt, imageRoot: imageContext.imageRoot, fromContext: true };
  return null;
}
function rewriteImageReferences(entries) {
  const ed = current()?.editor;
  if (!ed) return 0;
  const text = ed.text();
  let next = text;
  for (const [oldRef, newRef] of entries) {
    if (!oldRef || oldRef === newRef) continue;
    const oldDest = imageDestination(oldRef);
    next = next.split(`](${oldRef})`).join(`](${newRef})`)
      .split(`](${oldDest})`).join(`](${imageDestination(newRef)})`)
      .split(`src="${oldRef}"`).join(`src="${newRef}"`)
      .split(`src='${oldRef}'`).join(`src='${newRef}'`);
  }
  if (next === text) return 0;
  ed.applyChange({ from: 0, to: text.length, insert: next });
  return 1;
}
function switchImageSyntax(target = imageTarget()) {
  const ed = current()?.editor;
  if (!ed || !target) { notify('请先把光标放在图片上。', true); return; }
  const text = ed.text();
  const matches = imageMatchesIn(text);
  let match = matches.find(entry => entry.src === target.src && entry.alt === (target.alt || ''));
  if (!match && target.start !== undefined) match = matches.find(entry => entry.start === target.start && entry.end === target.end);
  if (!match) { notify('未在源码中找到这张图片。', true); return; }
  if (match.kind === 'markdown') {
    const html = `<img src="${match.src.replace(/"/g, '&quot;')}" alt="${(match.alt || '').replace(/"/g, '&quot;')}" />`;
    ed.applyChange({ from: match.start, to: match.end, insert: html });
  } else {
    ed.applyChange({ from: match.start, to: match.end, insert: markdownImage(match.alt || '', match.src) });
  }
}
function localImageReferences() {
  const text = current()?.editor.text() || '';
  return [...new Set(imageMatchesIn(text).map(match => match.src))].filter(ref => ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref));
}
async function uploadImageRefs(refs, doc = current()) {
  if (!doc) return;
  const list = [...new Set(refs.filter(ref => typeof ref === 'string' && ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)))];
  if (!list.length) { notify('文档未包含本地图片。', true); return; }
  try {
    const result = await api('uploadImages', doc.id, list);
    const entries = Object.entries(result?.map || {});
    if (entries.length) {
      rewriteImageReferences(entries);
      notify(`已上传 ${entries.length} 张图片`);
      await flush(doc);
    }
    if (result?.failures?.length) notify(result.failures.map(item => item.message).join('\n'), true);
  } catch (error) { notify(error.message, true); }
}
async function runImageBulk(mode) {
  const doc = current();
  if (!doc) return;
  const refs = localImageReferences();
  if (!refs.length) { notify('文档未包含本地图片。', true); return; }
  try {
    const result = await api('imageBulk', doc.id, mode, refs);
    if (!result) return;
    const entries = Object.entries(result.map || {}).filter(([oldRef, newRef]) => oldRef !== newRef);
    rewriteImageReferences(entries);
    notify(`${mode === 'move' ? '移动' : '复制'}了 ${entries.length} 张图片`);
    if (result.skipped?.length) notify(`有 ${result.skipped.length} 张图片无法处理`, true);
  } catch (error) { notify(error.message, true); }
}
// Editor → Default Copy Behavior: when "Copy Markdown source" is off, a
// copied selection inside the editor is converted to the rendered plain text.
document.addEventListener('copy', event => {
  if (prefs?.copyMarkdownByDefault !== false) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return;
  const node = selection.anchorNode?.nodeType === 3 ? selection.anchorNode.parentElement : selection.anchorNode;
  if (!node?.closest?.('.cm-content')) return;
  const doc = current();
  const source = doc?.editor.selectedText();
  if (!source) return;
  const container = document.createElement('div');
  container.innerHTML = renderMarkdown(source, doc.id, { chrome: false, mathNumbering: !!prefs.mathNumbering });
  const plain = (container.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  event.preventDefault();
  event.clipboardData?.setData('text/plain', plain);
});
document.addEventListener('keydown', event => {
  if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || String(event.key).toLowerCase() !== 'c') return;
  if (!prefs?.copyWholeLine) return;
  const doc = current(); const ed = doc?.editor;
  if (!ed || !ed.view.hasFocus || !ed.view.state.selection.main.empty) return;
  const ctx = lineContext();
  if (!ctx) return;
  event.preventDefault();
  api('writeClipboard', { text: `${ctx.line}\n` }).catch(error => notify(error.message, true));
});
function lineContext() {
  const ed = current()?.editor;
  if (!ed) return null;
  const text = ed.text();
  const caret = ed.caretOffset();
  const from = text.lastIndexOf('\n', caret - 1) + 1;
  const next = text.indexOf('\n', caret);
  const to = next < 0 ? text.length : next;
  return { ed, text, caret, from, to, line: text.slice(from, to), rel: caret - from };
}
function blockRange() {
  const ed = current()?.editor;
  if (!ed) return null;
  const text = ed.text();
  const caret = ed.caretOffset();
  let start = text.lastIndexOf('\n\n', caret);
  start = start < 0 ? 0 : start + 2;
  while (start < caret && text[start] === '\n') start++;
  let end = text.indexOf('\n\n', caret);
  if (end < 0) end = text.length;
  return { start, end };
}
function currentLinkTarget() {
  const ctx = lineContext();
  if (!ctx) return '';
  for (const match of ctx.line.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (ctx.rel >= match.index && ctx.rel <= match.index + match[0].length) return match[1];
  }
  const auto = ctx.line.match(/<(?:https?:|mailto:)[^>]+>/);
  return auto ? auto[0].slice(1, -1) : '';
}
function toggleTaskFlag(mode) {
  const ctx = lineContext();
  if (!ctx) return;
  const match = /^(\s*(?:>\s*)?)([-*+]\s+\[)([ xX])(\]\s*)/.exec(ctx.line);
  if (!match) { ctx.ed.insert('- [ ] '); return; }
  const next = mode === 'complete' ? 'x' : mode === 'incomplete' ? ' ' : match[3] === ' ' ? 'x' : ' ';
  const at = ctx.from + match[1].length + match[2].length;
  ctx.ed.replaceRange(at, at + 1, next);
}
function applyAlertBlock(kind) {
  const ctx = lineContext();
  if (!ctx) return;
  const selected = ctx.ed.selectedText();
  const raw = selected && !selected.includes('\n\n') ? selected : ctx.line;
  const body = raw.split('\n').map(line => line.startsWith('>') ? line : `> ${line}`).join('\n');
  const block = `> [!${kind.toUpperCase()}]\n${body}`;
  if (selected && !selected.includes('\n\n')) ctx.ed.replaceRange(ctx.from, ctx.to, block);
  else ctx.ed.replaceRange(ctx.from, ctx.to, block);
  ctx.ed.insert('\n');
}
function moveCurrentLine(direction) {
  const ctx = lineContext();
  if (!ctx) return;
  const lines = ctx.text.split('\n');
  const index = ctx.text.slice(0, ctx.from).split('\n').length - 1;
  const target = index + direction;
  if (target < 0 || target >= lines.length) return;
  [lines[index], lines[target]] = [lines[target], lines[index]];
  const start = lines.slice(0, Math.min(index, target)).reduce((sum, line) => sum + line.length + 1, 0);
  const end = lines.slice(0, Math.max(index, target) + 1).reduce((sum, line) => sum + line.length + 1, 0) - 1;
  ctx.ed.replaceRange(start, end, lines.slice(Math.min(index, target), Math.max(index, target) + 1).join('\n'));
}
function codeBlockAtCaret() {
  const ed = current()?.editor;
  if (!ed) return null;
  const text = ed.text();
  const caret = ed.caretOffset();
  const fences = [...text.matchAll(/^([ \t>]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^\1?\2[ \t]*$/gm)];
  for (const match of fences) {
    const start = match.index;
    const end = start + match[0].length;
    if (caret < start || caret > end) continue;
    const bodyStart = start + match[0].indexOf('\n') + 1;
    const closingStart = start + match[0].lastIndexOf('\n') + 1;
    const rawBody = text.slice(bodyStart, closingStart);
    return {
      start, end, bodyStart, bodyEnd: closingStart,
      rawBody,
      body: rawBody.replace(/\n$/, ''),
      language: match[3].trim().split(/\s+/)[0] || ''
    };
  }
  return null;
}
async function askOnlineImage() {
  return new Promise(resolve => {
    showDialog('插入网络图片', `<form class="setup-form" id="image-online-form">
      <label>图片地址<input id="image-online-url" type="url" placeholder="https://example.com/image.png" required></label>
      <label>替代文字（可选）<input id="image-online-alt" type="text" placeholder="图片说明"></label>
      <div class="dialog-actions"><button type="button" data-dismiss>取消</button><button class="primary" type="submit">插入</button></div>
    </form>`);
    const form = $('#image-online-form');
    const input = $('#image-online-url');
    input.focus();
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      if ($('#dialog').open) $('#dialog').close();
      resolve(value);
    };
    form.addEventListener('submit', event => {
      event.preventDefault();
      event.stopPropagation();
      const url = input.value.trim();
      if (!/^https?:\/\//i.test(url)) { notify('请输入 http(s) 图片地址。', true); input.focus(); return; }
      finish({ url, alt: $('#image-online-alt').value.trim() });
    });
    $('#dialog').addEventListener('close', () => finish(null), { once: true });
  });
}
async function insertOnlineImageNow() {
  const doc = current();
  if (!doc) return;
  const picked = await askOnlineImage();
  if (!picked) return;
  try {
    const reference = await api('insertImage', doc.id, { url: picked.url, alt: picked.alt || '图片' });
    if (reference) {
      doc.editor.insert(markdownImage(picked.alt || '图片', reference));
      await flush(doc);
      notify('已插入网络图片');
    }
  } catch (error) { notify(error.message, true); }
}
async function performImageZoom(target, percent) {
  if (percent === 'custom') {
    const value = await askEntryName('自定义缩放', '100', '请输入缩放百分比（例如 50 或 150%）。', '缩放比例');
    if (value === null || value === undefined) return;
    percent = Number(String(value).replace(/%/g, '').trim());
    if (!Number.isFinite(percent) || percent <= 0) { notify('请输入有效的缩放百分比。', true); return; }
  }
  const ed = current()?.editor;
  if (!ed) return;
  const image = target || imageTarget();
  if (!image) { notify('请先把光标放在图片上。', true); return; }
  const result = zoomImageInText(ed.text(), image, percent);
  if (!result) { notify('未在源码中找到这张图片。', true); return; }
  ed.view.dispatch({ changes: { from: result.from, to: result.to, insert: result.insert }, selection: { anchor: result.from + result.insert.length }, scrollIntoView: true });
  ed.view.focus();
  notify(`图片缩放已设为 ${Math.round(Number(percent))}%`);
}
async function pasteMatchStyle() {
  const ed = current()?.editor;
  if (!ed) return;
  try {
    const payload = await api('readClipboardPayload');
    const inCode = !!codeBlockAtCaret();
    const text = cleanMatchedPaste({ text: payload?.text ?? '', html: payload?.html ?? '', inCode });
    if (!text) { notify('剪贴板没有可粘贴的文本。', true); return; }
    ed.insert(text);
  } catch (error) { notify(error.message, true); }
}
function insertParagraphAround(direction) {
  const ed = current()?.editor;
  if (!ed) return;
  const text = ed.text();
  const edit = insertParagraphEdit(text, ed.caretOffset(), direction);
  ed.view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: { anchor: edit.caret }, scrollIntoView: true });
  ed.view.focus();
}
function insertFootnoteNow() {
  const ed = current()?.editor;
  if (!ed) return;
  const edit = insertFootnote(ed.text(), ed.caretOffset());
  ed.view.dispatch({ changes: { from: 0, to: ed.text().length, insert: edit.text }, selection: { anchor: edit.caret }, scrollIntoView: true });
  ed.view.focus();
  notify(`已插入脚注 [^${edit.number}] 并在文末补全定义`);
}
function autoIndentCode(whole) {
  const ed = current()?.editor;
  if (!ed) return;
  const block = codeBlockAtCaret();
  if (!block) { notify('请先把光标放入代码块。', true); return; }
  const raw = block.rawBody;
  const trailing = /\n$/.test(raw);
  const source = trailing ? raw.slice(0, -1) : raw;
  const lines = source.split('\n');
  const text = ed.text();
  const bodyStartLine = (text.slice(0, block.bodyStart).match(/\n/g) || []).length + 1;
  const selection = ed.view.state.selection.main;
  const firstLine = ed.view.state.doc.lineAt(selection.from).number;
  const lastLine = ed.view.state.doc.lineAt(selection.to).number;
  let startIndex = 0;
  let endIndex = lines.length;
  if (!whole) {
    startIndex = Math.max(0, Math.min(lines.length - 1, firstLine - bodyStartLine));
    endIndex = Math.max(startIndex + 1, Math.min(lines.length, lastLine - bodyStartLine + 1));
  }
  const nextRaw = reindentFenceBody(raw, startIndex, endIndex, {
    language: block.language, indentSize: Number(prefs.indentSize) || 2
  });
  ed.view.dispatch({ changes: { from: block.bodyStart, to: block.bodyEnd, insert: nextRaw }, scrollIntoView: true });
  const anchorLine = ed.view.state.doc.lineAt(Math.min(block.bodyStart, ed.view.state.doc.length));
  ed.view.dispatch({ selection: { anchor: anchorLine.from }, scrollIntoView: true });
  ed.view.focus();
  notify(whole ? '已自动缩进整段代码' : '已自动缩进选中代码');
}
async function reloadAllImages() {
  const editor = current()?.editor;
  if (!editor) return;
  editor.refreshRendered();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const stamp = Date.now();
  for (const img of document.querySelectorAll('.md-widget img')) {
    const raw = img.getAttribute('src') || '';
    if (!raw) continue;
    try {
      const url = new URL(raw, location.href);
      url.searchParams.set('reload', String(stamp));
      img.loading = 'eager';
      img.src = url.toString();
    } catch {
      img.loading = 'eager';
      img.src = `${raw}${raw.includes('?') ? '&' : '?'}reload=${stamp}`;
    }
  }
  notify('已重新加载所有图片');
}
async function saveAllDocuments() {
  const list = [...documents.values()].filter(doc => !cleanWelcome(doc));
  let dirtyCount = 0;
  let unnamed = 0;
  let saved = 0;
  let failed = 0;
  for (const doc of list) {
    if (!doc.dirty) continue;
    dirtyCount++;
    if (!doc.path) unnamed++;
    await save(doc, !doc.path, { commitCell: true });
    if (doc.dirty) failed++; else saved++;
  }
  if (!dirtyCount) { notify('没有需要保存的修改。'); return; }
  const parts = [];
  if (saved) parts.push(`已保存 ${saved} 篇文档`);
  if (unnamed) parts.push(`包含 ${unnamed} 篇未命名草稿`);
  if (failed) parts.push(`${failed} 篇未保存`);
  notify(parts.join('，'), failed > 0);
}
async function closeAllDocuments() {
  const ids = [...documents.keys()];
  for (const id of ids) {
    if (!documents.has(id)) continue;
    const closed = await closeDocument(id, false);
    if (!closed) return;
  }
  if (!documents.size) await addDocument(await api('newDocument', ''), true);
  notify('已关闭全部文档');
}
async function duplicateCurrent() {
  const doc = current();
  if (!doc) return;
  try {
    await flush(doc);
    const record = await api('duplicateDocument', doc.id);
    if (!record) return;
    await addDocument(record, true);
    notify(doc.path ? `已创建副本：${record.name}` : '已创建草稿副本');
  } catch (error) { notify(error.message, true); }
}
async function moveCurrentTo() {
  const doc = current();
  if (!doc) return;
  if (!doc.path) { notify('请先保存文档。', true); return; }
  try {
    await documentOperation(doc, async () => {
      await flush(doc);
      const result = await api('moveDocumentTo', doc.id);
      if (!result) return;
      await applySavedDocument(doc, result);
      if (folder) { folder = await api('refreshFolder'); drawSidebar(); }
      notify(`已移动到：${result.path}`);
    });
  } catch (error) { notify(error.message, true); }
}
async function openFileInfoNow() {
  const doc = current();
  if (!doc) return;
  await flush(doc).catch(() => {});
  try {
    const info = await api('fileInfo', doc.id);
    const stats = info.statistics || {};
    const time = value => value ? new Date(value).toLocaleString(activeUiLanguage() === 'en' ? 'en-US' : 'zh-CN') : (info.saved ? '—' : '未保存草稿');
    const rows = [
      ['路径', info.path || '未保存草稿'],
      ['文件大小', `${Number(info.size) || 0} 字节（${((Number(info.size) || 0) / 1024).toFixed(2)} KB）`],
      ['编码', info.encoding || 'UTF-8'],
      ['换行符', info.lineEnding || 'LF'],
      ['字数', String(stats.words ?? 0)],
      ['字符数', String(stats.characters ?? 0)],
      ['行数', String(stats.lines ?? 0)],
      ['段落数', String(stats.paragraphs ?? 0)],
      ['创建时间', time(info.created)],
      ['修改时间', time(info.modified)]
    ];
    showDialog('文件信息', `<table class="info-table" id="file-info-table"><tbody>${rows.map(([key, value]) => `<tr><th>${escapeHTML(key)}</th><td>${escapeHTML(value)}</td></tr>`).join('')}</tbody></table><div class="dialog-actions"><button class="primary" data-dismiss>关闭</button></div>`);
  } catch (error) { notify(error.message, true); }
}
async function revealCurrentInTree() {
  const doc = current();
  if (!doc) return;
  if (!doc.path) { notify('请先保存文档。', true); return; }
  try {
    const result = await api('revealInTree', doc.id);
    if (!result?.folder) return;
    const changed = !!result.changed || folder?.path !== result.folder.path;
    folder = result.folder;
    sideMode = 'files';
    setSidebarVisible(true);
    drawSidebar();
    refreshSearch();
    saveSession();
    requestAnimationFrame(() => {
      const target = [...document.querySelectorAll('#side-content [data-tree-path]')]
        .find(node => node.dataset.treePath === result.path && node.dataset.treeKind === 'file');
      if (!target) { notify('已定位到文件所在目录，请在文件树中查看。'); return; }
      for (let parent = target.parentElement; parent; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
      target.classList.add('reveal-target');
      target.setAttribute('aria-current', 'page');
      target.scrollIntoView({ block: 'center' });
      setTimeout(() => target.classList.remove('reveal-target'), 2200);
    });
    if (changed) notify(`已打开文稿所在文件夹：${folder.path}`);
  } catch (error) { notify(error.message, true); }
}
async function reloadFromDiskNow() {
  const doc = current();
  if (!doc) return;
  if (!doc.path) { notify('文档尚未保存到文件。', true); return; }
  const reload = async () => {
    try {
      const record = await api('reloadDocument', doc.id);
      await applyDiskVersion(doc.id, record);
      if (record.encoding) doc.encoding = record.encoding;
      updateStats(); drawSidebar();
      notify(record.discarded ? `已重新加载磁盘版本。本地内容已另存为：${record.discarded}` : '已重新加载磁盘版本。');
    } catch (error) { notify(error.message, true); }
  };
  if (!doc.dirty) { await reload(); return; }
  showDialog('从磁盘重新加载', `<p class="dialog-description">“${escapeHTML(doc.name)}”有未保存的修改。重新加载会读取磁盘上的内容，当前本地内容会另存为恢复副本。</p><div class="dialog-actions"><button data-dismiss>取消</button><button class="primary" id="reload-disk-confirm">重新加载</button></div>`);
  $('#reload-disk-confirm').addEventListener('click', () => { $('#dialog').close(); reload(); });
}
async function reopenWithEncodingNow(encoding) {
  const doc = current();
  if (!doc) return;
  if (!doc.path) { notify('文档尚未保存到文件。', true); return; }
  try {
    const record = await api('reopenWithEncoding', doc.id, encoding);
    doc.savedContent = record.content;
    if (record.encoding) doc.encoding = record.encoding;
    doc.error = '';
    doc.editor.setContent(record.content);
    doc.dirty = doc.content !== record.content;
    updateChrome(); updateStats(); drawSidebar();
    notify(record.discarded ? `已以 ${record.encoding} 重新打开。本地内容已另存为：${record.discarded}` : `已以 ${record.encoding} 重新打开`);
  } catch (error) { notify(error.message, true); }
}
function openPageSetupNow() {
  const config = { ...defaultPdfExport(), ...(prefs.pdfExport || {}) };
  const sizes = [['css', '跟随打印样式（A4）'], ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['A6', 'A6'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['Tabloid', 'Tabloid'], ['Ledger', 'Ledger']];
  const margins = [['css', '与打印样式一致（20 / 18 mm）'], ['normal', '常规（1 in）'], ['narrow', '窄（0.5 in）'], ['wide', '宽（1.5 in）']];
  showDialog('页面设置', `<form class="setup-form" id="page-setup-form">
    <label>纸张尺寸<select id="page-setup-size" name="pageSize">${sizes.map(([value, label]) => `<option value="${value}" ${config.pageSize === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label>方向<select id="page-setup-orientation" name="orientation"><option value="portrait" ${config.landscape ? '' : 'selected'}>纵向</option><option value="landscape" ${config.landscape ? 'selected' : ''}>横向</option></select></label>
    <label>页边距<select id="page-setup-margins" name="margins">${margins.map(([value, label]) => `<option value="${value}" ${config.margins === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label>页眉<input id="page-setup-header" name="header" type="text" maxlength="500" value="${escapeHTML(config.header || '')}" placeholder="例如：\${pageNo} / \${pageCount}"></label>
    <label>页脚<input id="page-setup-footer" name="footer" type="text" maxlength="500" value="${escapeHTML(config.footer || '')}" placeholder="例如：第 \${pageNo} 页"></label>
    <label class="checkbox-label"><span>显示页码</span><input id="page-setup-page-numbers" name="pageNumbers" type="checkbox" ${config.pageNumbers ? 'checked' : ''}></label>
    <div class="dialog-actions"><button type="button" data-dismiss>取消</button><button class="primary" type="submit">保存</button></div>
  </form>`);
}
async function moveTabToNewWindow() {
  const doc = current();
  if (!doc) return;
  await flush(doc).catch(() => {});
  const keepOriginal = documents.size <= 1;
  try {
    const result = await api('moveTabToNewWindow', doc.id, !keepOriginal);
    if (!result?.moved) return;
    if (!keepOriginal) {
      const id = doc.id;
      clearTimeout(doc.viewTimer); clearTimeout(doc.timer); clearTimeout(doc.statsTimer);
      doc.editor.destroy();
      documents.delete(id);
      refreshSearch();
      if (documents.size) activate([...documents.keys()].at(-1), false);
      else { activeId = undefined; await addDocument(await api('newDocument', ''), false); }
      drawSidebar(); saveSession();
    }
    notify('已移到新窗口');
  } catch (error) { notify(error.message, true); }
}
async function mergeAllWindowsNow() {
  try {
    const records = await api('mergeAllWindows');
    let merged = 0;
    for (const record of records || []) {
      if (!record) continue;
      if (documents.has(record.id)) {
        const existing = documents.get(record.id);
        if (record.replaceContent && existing && existing.content !== record.content) {
          existing.savedContent = record.dirty ? '' : record.content;
          existing.editor.setContent(record.content);
          existing.dirty = !!record.dirty;
          updateChrome(); updateStats(); drawSidebar();
        }
        continue;
      }
      const activeDoc = current();
      if (activeDoc && cleanWelcome(activeDoc) && documents.size === 1) {
        welcomeId = null;
        await closeDocument(activeDoc.id, false);
      }
      await addDocument(record, true);
      merged++;
    }
    notify(merged ? `已合并 ${merged} 篇文档` : '没有其他窗口可合并');
  } catch (error) { notify(error.message, true); }
}
function showHelpTopic(topic) {
  const topics = {
    'whats-new': ['更新内容', '<h3>本版本重点</h3><p>补齐 Typora 1.14.18 的文件、编辑、段落、图像、视图、窗口与帮助菜单入口：全部保存 / 关闭全部、创建副本、移动到…、文件信息、在文件树中显示、从磁盘重新加载、指定编码重新打开与独立页面设置。</p><p>新增替换与空格子菜单、拼写检查、代码自动缩进、按块边界插入段落、脚注自动编号与定义补全、网络图片插入、图片缩放与重新加载缓存失效，以及字数统计 / 大纲浮窗。</p>', 'What\'s New', '<h3>Highlights</h3><p>Completed the Typora 1.14.18 File, Edit, Paragraph, Image, View, Window and Help menu entries: Save All / Close All, Duplicate, Move To…, File Info, Reveal in File Tree, Reload from Disk, Reopen with Encoding and independent Page Setup.</p><p>Added Substitutions and Whitespace submenus, spell check, code auto-indent, insert paragraph at block boundaries, automatic footnote numbering and definitions, online image insertion, image zoom and reload cache busting, plus the word count and outline popovers.</p>'],
    'quick-start': ['快速入门', '<h3>开始写作</h3><p>按 <kbd>⌘/Ctrl+N</kbd> 新建文稿，<kbd>⌘/Ctrl+O</kbd> 打开已有 Markdown 文件。行首输入 <code>/</code> 可快速插入标题、列表、表格和代码块。</p><h3>排版与源码</h3><p>离开当前段落后文字会按 Markdown 排版；点击排版内容即可继续编辑。按 <kbd>⌘/Ctrl+/</kbd> 切换 Markdown 源码模式。</p><h3>导出与发布</h3><p>文件 → 导出支持 PDF、HTML、PNG 以及通过 Pandoc 转换的 Word / OpenOffice / Epub 等格式；页面设置可控制纸张、方向、页边距、页眉页脚与页码。</p>', 'Quick Start', '<h3>Start Writing</h3><p>Press <kbd>⌘/Ctrl+N</kbd> for a new document and <kbd>⌘/Ctrl+O</kbd> to open an existing Markdown file. Type <code>/</code> at the start of a line to insert headings, lists, tables and code blocks.</p><h3>Typesetting and Source</h3><p>Text is typeset as Markdown once you leave the current paragraph; click typeset content to keep editing. Press <kbd>⌘/Ctrl+/</kbd> to toggle Markdown source mode.</p><h3>Export and Publish</h3><p>File → Export supports PDF, HTML, PNG and Pandoc formats such as Word / OpenOffice / Epub; Page Setup controls paper, orientation, margins, headers, footers and page numbers.</p>'],
    'markdown-reference': ['Markdown 语法参考', '<h3>标题与段落</h3><pre># 一级标题\n## 二级标题\n正文段落</pre><h3>强调与行内标记</h3><pre>**粗体**  *斜体*  ~~删除线~~  ==高亮==  `行内代码`</pre><h3>列表与引用</h3><pre>- 无序列表\n1. 有序列表\n- [ ] 任务项\n> 引用内容</pre><h3>链接与图片</h3><pre>[链接文字](https://example.com)\n![替代文字](assets/image.png)</pre><h3>代码块与公式块</h3><pre>```js\nconsole.log("hello");\n```\n$$\nE = mc^2\n$$</pre><h3>表格</h3><pre>| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |</pre><h3>脚注</h3><pre>正文引用[^1]\n\n[^1]: 脚注定义内容</pre>', 'Markdown Reference', '<h3>Headings and Paragraphs</h3><pre># Heading 1\n## Heading 2\nParagraph text</pre><h3>Emphasis and Inline Marks</h3><pre>**Bold**  *Italic*  ~~Strike~~  ==Highlight==  `Inline Code`</pre><h3>Lists and Quotes</h3><pre>- Bullet list\n1. Ordered list\n- [ ] Task item\n> Quoted text</pre><h3>Links and Images</h3><pre>[Link text](https://example.com)\n![Alt text](assets/image.png)</pre><h3>Code and Math Blocks</h3><pre>```js\nconsole.log("hello");\n```\n$$\nE = mc^2\n$$</pre><h3>Tables</h3><pre>| Column 1 | Column 2 |\n| --- | --- |\n| Cell | Cell |</pre><h3>Footnotes</h3><pre>Body reference[^1]\n\n[^1]: Footnote definition</pre>'],
    'pandoc': ['安装与使用 Pandoc', '<h3>为什么需要 Pandoc</h3><p>墨页的 Word (.docx)、OpenOffice (.odt)、RTF、Epub、LaTeX、MediaWiki、reStructuredText、Textile 与 OPML 导出，以及这些格式的导入都依赖本机的 Pandoc。</p><h3>安装</h3><p>macOS 可使用 Homebrew：<code>brew install pandoc</code>；Windows 可从 pandoc.org/installing.html 下载安装包；Linux 使用发行版包管理器安装。</p><h3>在墨页中使用</h3><p>安装后在偏好设置 → 导出 → Pandoc 路径中填写可执行文件路径（留空自动检测），重启或重新导出即可解锁全部格式。</p>', 'Install and Use Pandoc', '<h3>Why Pandoc</h3><p>Inkstone exports to Word (.docx), OpenOffice (.odt), RTF, Epub, LaTeX, MediaWiki, reStructuredText, Textile and OPML, and imports those formats, through local Pandoc.</p><h3>Install</h3><p>On macOS use Homebrew: <code>brew install pandoc</code>; on Windows download the installer from pandoc.org/installing.html; on Linux use your distribution package manager.</p><h3>Use in Inkstone</h3><p>After installing, set the Pandoc executable path in Preferences → Export → Pandoc Path (leave blank to auto-detect); restart or export again to unlock all formats.</p>'],
    'custom-themes': ['自定义主题', '<h3>内置主题</h3><p>墨页内置 Github、Gothic、Newsprint、Night、Pixyll 与 Whitey 六套原创自绘的同风格主题（系统字体栈，不含第三方主题或字体文件），可在主题菜单或偏好设置 → 外观中切换。</p><h3>自定义 CSS</h3><p>从主题菜单或偏好设置打开主题文件夹，将 <code>.css</code> 文件放入其中，重新打开偏好设置即可在主题下拉列表里选择“自定义 · 文件名”。主题中的相对字体与图片引用会被本地加载为内联资源。</p>', 'Custom Themes', '<h3>Built-in Themes</h3><p>Inkstone includes six original built-in themes in familiar styles: Github, Gothic, Newsprint, Night, Pixyll and Whitey. They use system font stacks and bundle no third-party themes or font files. Switch them from the Theme menu or Preferences → Appearance.</p><h3>Custom CSS</h3><p>Open the theme folder from the Theme menu or Preferences, place a <code>.css</code> file there, then reopen Preferences and pick “Custom · filename” in the theme list. Relative fonts and images in a theme are inlined locally.</p>'],
    'images': ['在墨页中使用图片', '<h3>插入图片</h3><p>可直接粘贴或拖入图片，也可使用段落 → 插入图片…、格式 → 图像 → 插入本地图片… 或插入网络图片…。</p><h3>保存位置</h3><p>偏好设置 → 图片中可设置复制到当前目录、<code>./assets</code>、<code>./${filename}.assets</code> 或自定义路径，并控制相对路径、<code>./</code> 前缀与 URL 转义。</p><h3>图片工具</h3><p>格式 → 图像支持打开图片位置、转换 Markdown / HTML 图片语法、缩放图片、复制 / 移动 / 删除图片、批量复制 / 移动所有图片、重新加载所有图片，以及通过 PicGo / PicList / 自定义命令上传图片。</p>', 'Use Images in Inkstone', '<h3>Insert Images</h3><p>Paste or drop images directly, or use Paragraph → Insert Image…, Format → Images → Insert Local Images… or Insert Online Image….</p><h3>Save Location</h3><p>Preferences → Images lets you copy images to the current folder, <code>./assets</code>, <code>./${filename}.assets</code> or a custom path, and control relative paths, the <code>./</code> prefix and URL escaping.</p><h3>Image Tools</h3><p>Format → Images supports revealing image locations, switching Markdown / HTML image syntax, zooming, copying / moving / deleting images, bulk copy / move of all images, reloading all images, and uploading through PicGo / PicList / a custom command.</p>'],
    'changelog': ['更新日志', '<h3>v1.1.0</h3><ul><li>补齐 Typora 1.14.18 差异中的核心菜单项与真实交互行为。</li><li>新增全部保存、关闭全部、创建副本、移动到、文件信息、从磁盘重新加载与指定编码重新打开。</li><li>新增独立页面设置、替换 / 拼写 / 空格子菜单、代码工具自动缩进、块边界插入段落与脚注自动补全。</li><li>新增网络图片插入、图片缩放与重新加载缓存刷新，以及字数统计与大纲浮窗。</li></ul><h3>更早版本</h3><ul><li>v1.0：主题、偏好七页、语法开关、导出格式与图片上传。</li><li>v0.9：表格图形化编辑、保存历史、外部修改提示与撤销。</li></ul>', 'Change Log', '<h3>v1.1.0</h3><ul><li>Completed the core menu entries and real behaviours from the Typora 1.14.18 parity gap list.</li><li>Added Save All, Close All, Duplicate, Move To, File Info, Reload from Disk and Reopen with Encoding.</li><li>Added independent Page Setup, Substitutions / Spelling / Whitespace submenus, code auto-indent, block-boundary paragraph insertion and automatic footnotes.</li><li>Added online image insertion, image zoom and reload cache busting, plus word count and outline popovers.</li></ul><h3>Earlier Versions</h3><ul><li>v1.0: themes, seven preferences pages, syntax switches, export formats and image upload.</li><li>v0.9: visual table editing, save history, external change prompts and undo.</li></ul>'],
    'credits': ['致谢', '<p>墨页使用并感谢以下开源项目：CodeMirror 6、markdown-it 及其插件、KaTeX、highlight.js、Mermaid、DOMPurify、lucide-static、parse5、fflate、Vite 与 Electron。</p><p>同时感谢 Typora 提供的优秀 Markdown 编辑体验与菜单设计参考。</p>', 'Credits', '<p>Inkstone uses and thanks these open-source projects: CodeMirror 6, markdown-it and its plugins, KaTeX, highlight.js, Mermaid, DOMPurify, lucide-static, parse5, fflate, Vite and Electron.</p><p>Thanks also to Typora for an excellent Markdown editing experience and menu design reference.</p>']
  };
  const entry = topics[topic] || topics['quick-start'];
  const english = activeUiLanguage() === 'en';
  showDialog(english ? entry[2] : entry[0], `<div class="help-text" id="help-topic" data-topic="${escapeHTML(topic)}">${english ? entry[3] : entry[1]}</div>`);
}
async function runCommand(command, detail) {
  const editor = current()?.editor;
  try {
    if (/^heading-[1-6]$/.test(command)) { editor?.prefix('#'.repeat(Number(command.slice(-1))) + ' '); return; }
    if (command.startsWith('table-') && command !== 'table') { await runTableCommand(command); return; }
    const wrap = { bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], 'inline-code': ['`', '`'], link: ['[', '](https://)', '链接文字'], comment: ['<!-- ', ' -->'], 'inline-math': ['$', '$'], highlight: ['==', '=='], superscript: ['^', '^'], subscript: ['~', '~'] };
    if (wrap[command]) { editor?.wrap(...wrap[command]); return; }
    const inserts = {
      code: '\n```typescript\n\n```\n', math: '\n$$\nE = mc^2\n$$\n', table: '\n| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |\n',
      diagram: '\n```mermaid\nflowchart LR\n  A[开始] --> B[完成]\n```\n', toc: '\n[TOC]\n', 'horizontal-rule': '\n---\n',
      'yaml-front-matter': '---\ntitle: 新文档\n---\n\n', 'link-reference': '\n[链接]: https://\n'
    };
    if (command === 'footnote') { insertFootnoteNow(); return; }
    if (inserts[command]) { editor?.insert(inserts[command]); return; }
    const simple = {
      'paragraph': () => editor?.heading(0),
      'heading-up': () => editor?.heading(-1),
      'heading-down': () => editor?.heading(1),
      'ordered-list': () => editor?.list('ordered'),
      'unordered-list': () => editor?.list('unordered'),
      indent: () => editor?.indent(),
      outdent: () => editor?.outdent(),
      'select-line': () => editor?.selectLine(),
      'select-scope': () => editor?.selectScope(),
      'delete-line': () => editor?.deleteLine(),
      'delete-word': () => editor?.deleteWord(),
      'jump-top': () => editor?.jumpTop(),
      'jump-bottom': () => editor?.jumpBottom(),
      'jump-to-selection': () => editor?.jumpToSelection(),
      'jump-line-start': () => { const ctx = lineContext(); if (ctx) ctx.ed.selectRange(ctx.from, ctx.from); },
      'jump-line-end': () => { const ctx = lineContext(); if (ctx) ctx.ed.selectRange(ctx.to, ctx.to); },
      'select-block': () => { const range = blockRange(); if (range) editor?.selectRange(range.start, range.end); },
      'delete-block': () => { const range = blockRange(); if (range) editor?.replaceRange(range.start, range.end, ''); },
      'select-word': () => editor?.selectScope(),
      'move-row-up': () => moveCurrentLine(-1),
      'move-row-down': () => moveCurrentLine(1),
      'insert-paragraph-before': () => insertParagraphAround('before'),
      'insert-paragraph-after': () => insertParagraphAround('after'),
      'code-auto-indent-selected': () => autoIndentCode(false),
      'code-auto-indent-whole': () => autoIndentCode(true),
      'task-toggle': () => toggleTaskFlag('toggle'),
      'task-complete': () => toggleTaskFlag('complete'),
      'task-incomplete': () => toggleTaskFlag('incomplete'),
      'alert-note': () => applyAlertBlock('NOTE'),
      'alert-tip': () => applyAlertBlock('TIP'),
      'alert-important': () => applyAlertBlock('IMPORTANT'),
      'alert-warning': () => applyAlertBlock('WARNING'),
      'alert-caution': () => applyAlertBlock('CAUTION'),
      'line-endings-crlf': () => editor?.setLineEnding('crlf'),
      'line-endings-lf': () => editor?.setLineEnding('lf'),
      'math-refresh': () => editor?.refreshRendered(),
      'copy-plain': () => api('writeClipboard', { text: editor?.selectedText() ?? '' }),
      'copy-without-theme-styling': () => runCommand('copy-html'),
      'paste-match-style': () => pasteMatchStyle(),
      'copy-image-content': async () => { const target = imageTarget(); if (!target) { notify('请先把光标放在图片上。', true); return; } await api('copyImageContent', activeId, target.src, target.imageRoot ?? null); notify('图片内容已复制到剪贴板'); },
      'spellcheck-document': () => { editor?.checkSpelling?.(); notify('已检查当前文稿的拼写'); },
      'save-all': () => saveAllDocuments(),
      'close-all': () => closeAllDocuments(),
      duplicate: () => duplicateCurrent(),
      'move-to': () => moveCurrentTo(),
      'file-info': () => openFileInfoNow(),
      'reveal-in-tree': () => revealCurrentInTree(),
      'reload-from-disk': () => reloadFromDiskNow(),
      'image-insert-online': () => insertOnlineImageNow(),
      'image-zoom': () => performImageZoom(imageTarget(), detail),
      'image-reload-all': () => reloadAllImages(),
      'toggle-editor-toolbar': () => setPreferences({ showEditorToolbar: !prefs.showEditorToolbar }),
      'toggle-tab-bar': () => setPreferences({ showTabs: prefs.showTabs === false }),
      'word-count-popover': () => toggleStatusPopover('words'),
      'outline-popover': () => toggleStatusPopover('outline'),
      'move-tab-to-new-window': () => moveTabToNewWindow(),
      'merge-all-windows': () => mergeAllWindowsNow(),
      'open-link': () => { const target = currentLinkTarget(); if (target) return navigateLink(target); },
      'copy-link-address': async () => { const target = currentLinkTarget(); if (target) { await api('writeClipboard', { text: target }); notify('链接地址已复制'); } },
      'image-multi': () => insertLocalImagesNow(),
      'image-switch-syntax': () => switchImageSyntax(),
      'image-reveal': async () => { const target = imageTarget(); if (!target) { notify('请先把光标放在图片上。', true); return; } await api('imageReveal', activeId, target.src, target.imageRoot ?? null); },
      'image-delete': async () => { const target = imageTarget(); if (!target) { notify('请先把光标放在图片上。', true); return; } const done = await api('imageDelete', activeId, target.src, target.imageRoot ?? null); if (done) notify('图片文件已移到废纸篓'); },
      'image-upload': async () => { const target = imageTarget(true); if (!target) { notify('请先把光标放在图片上或右键点击图片。', true); return; } await uploadImageRefs([target.src]); },
      'image-upload-all': () => uploadImageRefs(localImageReferences()),
      'image-copy-to': async () => { const target = imageTarget(); if (!target) { notify('请先把光标放在图片上。', true); return; } const reference = await api('imageCopyTo', activeId, target.src, target.imageRoot ?? null); if (reference) { rewriteImageReferences([[target.src, reference]]); notify('图片已复制到所选文件夹'); } },
      'image-move-to': async () => { const target = imageTarget(); if (!target) { notify('请先把光标放在图片上。', true); return; } const reference = await api('imageMoveTo', activeId, target.src, target.imageRoot ?? null); if (reference) { rewriteImageReferences([[target.src, reference]]); notify('图片已移动并更新引用'); } },
      'image-copy-all': () => runImageBulk('copy'),
      'image-move-all': () => runImageBulk('move'),
      'code-copy-content': async () => {
        const block = codeBlockAtCaret();
        if (!block) { notify('请先把光标放入代码块。', true); return; }
        await api('writeClipboard', { text: block.body });
        notify('代码块内容已复制');
      },
      replace: () => editor?.find(),
      'clear-format': () => editor?.clearFormat(),
      underline: () => editor?.wrap('<u>', '</u>', '文字'),
      'copy-markdown': () => api('writeClipboard', { text: selectedSource() }),
      'copy-html': async () => {
        const source = selectedSource();
        // The export path waits for on-demand languages too, so the clipboard
        // copy matches what the editor shows.
        await ensureRenderers(source);
        await api('writeClipboard', { text: source, html: renderMarkdown(source, activeId, { chrome: false, mathNumbering: !!prefs.mathNumbering }) });
      },
      'paste-plain': async () => { const text = await api('readClipboardText'); editor?.insert(String(text).replace(/\r\n/g, '\n')); },
      'panel-outline': () => { sideMode = 'outline'; setSidebarVisible(true); drawSidebar(); },
      'panel-files': () => { sideMode = 'files'; setSidebarVisible(true); drawSidebar(); },
      'panel-articles': () => { sideMode = 'articles'; setSidebarVisible(true); drawSidebar(); },
      'zoom-in': () => zoomWindow(1),
      'zoom-out': () => zoomWindow(-1),
      'zoom-reset': () => zoomWindow(0),
      fullscreen: () => api('fullscreen'),
      'themes-folder': () => api('openThemesFolder'),
      'history-folder': () => api('history'),
      'next-document': () => {
        const ids = [...documents.keys()];
        if (ids.length > 1) activate(ids[(ids.indexOf(activeId) + 1) % ids.length]);
      },
      'previous-document': () => {
        const ids = [...documents.keys()];
        if (ids.length > 1) activate(ids[(ids.indexOf(activeId) - 1 + ids.length) % ids.length]);
      },
      'app-menu': async () => {
        // Windows / Linux: pop the full native menu from the topbar button.
        const rect = $('.app-menu-button')?.getBoundingClientRect();
        await api('appMenu', { x: Math.round(rect?.left || 0), y: Math.round(rect?.bottom || 38) });
      }
    };
    if (simple[command]) { await simple[command](); return; }
    switch (command) {
      case 'sort-files': await setPreferences({ reverseFiles: !prefs.reverseFiles }); drawSidebar(); break;
      case 'inspect':
        if (prefs.focus) await setPreferences({focus:false});
        inspector.show(); break;
      case 'heading-search': if (prefs.focus) await setPreferences({focus:false}); await inspector.search(); break;
      case 'paragraph-up': case 'paragraph-down':
        if (!moveParagraph(current()?.editor.view, command === 'paragraph-up' ? -1 : 1))
          notify(prefs.paragraphMoves ? '请选择与其他普通段落相邻的正文。' : '请先在偏好设置中开启段落拖动。');
        break;
      case 'resources':
        await Promise.all([...documents.values()].map(doc => flush(doc)));
        await openResources({ current, api, showDialog, notify, flush, runCommand, folder, prefs, setPreferences });
        break;
      case 'publish': {
        const { openPublish } = await import('./publish.js');
        await openPublish({ current, api, showDialog, notify, flush, runCommand, displayName, ensureRenderers, exportCSS, prefs, native });
        break;
      }
      case 'assistant':
      case 'assistant-settings': {
        if (!native) break;
        const { openAssistant } = await import('./assistant.js');
        await openAssistant({ api, current, showDialog, notify, captureSelection, flush }, command === 'assistant-settings');
        break;
      }
      case 'desk': case 'drafts': case 'pending-notes': case 'writing-stats':
        await openDesk(command); break;
      case 'park-draft':
        if (current()?.path || !current()?.dirty) { notify('先在未命名文稿里写一点内容。'); break; }
        await closeDocument(activeId, true, false, true);
        break;
      case 'pin': case 'favorite': case 'close-others': case 'tab-left': case 'tab-right':
        await manageTabs(command, detail?.id || activeId); break;
      case 'selection-link': await linkSelection(); break;
      case 'copy-selection-image': await copySelectionImage(); break;
      case 'writing-note-add': await addWritingNote(); break;
      case 'undo': editor?.undo(); break;
      case 'redo': editor?.redo(); break;
      case 'welcome-new':
      case 'new': {
        const example = current();
        const record = await api('newDocument', '');
        if (cleanWelcome(example) && await closeDocument(example.id, false)) {
          welcomeId = null;
        }
        await addDocument(record, true);
        break;
      }
      case 'new-tab': await addDocument(await api('newDocument', ''), true); break;
      case 'new-window': await api('newWindow'); break;
      case 'welcome-open':
      case 'open': await openDocuments(await api('openDocument')); break;
      case 'folder': { const selected = await api('openFolder'); if (selected) { folder = selected; refreshSearch(); sideMode = 'files'; setSidebarVisible(true); drawSidebar(); } saveSession(); break; }
      case 'open-recent': {
        if (!detail?.path) break;
        await openDocuments(await api('openPath', detail.path));
        break;
      }
      case 'open-recent-folder': {
        if (!detail?.path) break;
        const info = await api('openFolderPath', detail.path);
        if (info) { folder = info; refreshSearch(); sideMode = 'files'; setSidebarVisible(true); drawSidebar(); saveSession(); }
        break;
      }
      case 'refresh-recent': recentFiles = await api('recentFiles'); break;
      case 'folder-search': {
        sideMode = 'search';
        setSidebarVisible(true);
        drawSidebar();
        $('#folder-search-input')?.focus();
        break;
      }
      case 'recent-files': {
        recentFiles = await api('recentFiles');
        const rows = recentFiles.length
          ? recentFiles.map(file => `<button class="quick-item" data-quick-path="${escapeHTML(file.path)}"><strong>${escapeHTML(file.name)}</strong><span>${escapeHTML(file.path)}</span></button>`).join('')
          : '<div class="empty-state"><p>还没有最近打开的文件</p><small>打开或保存文档后，它会出现在这里和“文件 → 最近打开”菜单中。</small></div>';
        showDialog('最近打开', `<p class="dialog-description">最多保留 20 个文件；已删除的文件会自动移除。</p><div class="menu-list">${rows}</div>`);
        break;
      }
      case 'save': await save(current(), false, { commitCell: true }); break;
      case 'save-as': await save(current(), true, { commitCell: true }); break;
      case 'close': await closeDocument(activeId); break;
      case 'find': editor?.find(); break;
      case 'source': {
        sourceMode = !sourceMode;
        editor?.setSource(sourceMode); editor?.view.focus();
        $('#mode-label').textContent = sourceMode ? 'Markdown 源码' : '即时渲染';
        const sourceButton = $('[data-command="source"]');
        sourceButton.setAttribute('aria-pressed', String(sourceMode));
        sourceButton.title = sourceMode ? '返回排版视图' : '切换源码模式';
        if (editor) notifySourceFallback(current());
        break;
      }
      case 'toolbar-menu': showDialog('更多操作', toolbarMenuHTML(sourceMode, native)); break;
      case 'expand-tools':
        $('.main-pane').classList.remove('tools-folded');
        $('.status-actions [data-command="focus"]').focus({ preventScroll: true });
        break;
      case 'sidebar': setSidebarVisible(document.body.classList.contains('sidebar-hidden')); break;
      case 'focus': await setPreferences({ focus: !prefs.focus }); break;
      case 'typewriter': await setPreferences({ typewriter: !prefs.typewriter }); break;
      case 'theme': {
        if (String(prefs.theme).startsWith('builtin:')) {
          const ids = BUILTIN_THEMES.map(([id]) => id);
          await setPreferences({ theme: ids[(ids.indexOf(prefs.theme) + 1) % ids.length] });
          break;
        }
        const themes = ['light', 'dark', 'sepia'];
        const currentTheme = prefs.theme === 'system' ? document.documentElement.dataset.theme : prefs.theme;
        await setPreferences({ theme: themes[(themes.indexOf(currentTheme) + 1) % themes.length] });
        break;
      }
      case 'set-theme': {
        if (THEME_IDS.has(detail)) await setPreferences({ theme: detail });
        break;
      }
      case 'toggle-pref': {
        if (detail && Object.prototype.hasOwnProperty.call(prefs, detail)) {
          const currentValue = detail === 'firstLineIndent' || detail === 'indentFirstLine'
            ? !!(prefs.firstLineIndent || prefs.indentFirstLine)
            : !!prefs[detail];
          await setPreferences({ [detail]: !currentValue });
          if (detail === 'insertFinalNewLine') notify(prefs.insertFinalNewLine ? '保存时将在文末添加空行' : '已关闭文末空行');
        }
        break;
      }
      case 'theme-system': await setPreferences({ theme: 'system' }); break;
      case 'theme-light': await setPreferences({ theme: 'light' }); break;
      case 'theme-dark': await setPreferences({ theme: 'dark' }); break;
      case 'theme-sepia': await setPreferences({ theme: 'sepia' }); break;
      case 'read-only': {
        await setPreferences({ readOnly: !prefs.readOnly });
        notify(prefs.readOnly ? '已进入只读模式' : '已退出只读模式');
        break;
      }
      case 'always-on-top': {
        await setPreferences({ alwaysOnTop: !prefs.alwaysOnTop });
        notify(prefs.alwaysOnTop ? '窗口已保持在最前端' : '已取消保持最前端');
        break;
      }
      case 'status-bar': await setPreferences({ statusBarVisible: prefs.statusBarVisible === false }); break;
      case 'toggle-ui': await setPreferences({ uiMode: prefs.uiMode === 'workbench' ? 'typora' : 'workbench' }); break;
      case 'quote': editor?.prefix('> '); break;
      case 'task': editor?.prefix('- [ ] '); break;
      case 'image': await insertImage(); break;
      case 'image-root': {
        // The explicit local entry for typora-root-url. The chosen folder is
        // written into the document's own front matter, not into hidden state,
        // so the preview, exports and a later reopen all read the same value.
        const doc = current();
        if (!doc) break;
        const picked = await api('chooseImageRoot', doc.id);
        if (!picked) break;
        const change = setFrontMatterImageRoot(doc.editor.text(), picked.value);
        if (!change) { notify('无法写入文档属性。', true); break; }
        doc.editor.applyChange(change);
        notify(`图片根目录已设为：${picked.value}`);
        break;
      }
      case 'import': { const doc = await api('importDocument'); if (doc) await openDocuments(doc); break; }
      case 'export': {
        // Presets are stored in the main process and shared by windows. Refresh
        // before drawing the dialog so another window's saved preset and the
        // last successful PDF defaults are visible here too.
        const latestSettings = await api('settings').catch(() => null);
        syncPdfSettings(prefs, latestSettings);
        const external = ['docx', 'odt', 'rtf', 'epub', 'tex', 'rst', 'mediawiki', 'textile', 'opml'];
        // The browser preview only knows the browser's print dialog and a
        // download; it must not advertise PNG or the main-process PDF options.
        const formats = native ? ['pdf', 'png', 'html'] : ['pdf', 'html'];
        const descriptions = {
          pdf: '适合打印或发送',
          docx: 'Word 文档（Pandoc）', odt: 'OpenOffice 文档（Pandoc）', rtf: 'RTF 富文本（Pandoc）',
          epub: 'EPUB 电子书（Pandoc）', tex: 'LaTeX 源码（Pandoc）', rst: 'reStructuredText（Pandoc）',
          mediawiki: 'MediaWiki 标记（Pandoc）', textile: 'Textile 标记（Pandoc）', opml: 'OPML 大纲（Pandoc）',
          html: '自包含样式与图片',
          'html-unstyled': '无样式 · 语义 HTML',
          png: '整篇长图 · 离线捕获',
          zip: 'Markdown 原稿与本地图片'
        };
        const formatButton = format => {
          const needsPandoc = external.includes(format);
          const locked = needsPandoc && !capabilities.installed;
          const label = ({ html: '网页 · HTML', png: '长图 · PNG', 'html-unstyled': '无样式 HTML',
            docx: 'Word · DOCX', odt: 'OpenOffice · ODT', rtf: 'RTF', epub: 'EPUB', tex: 'LaTeX', rst: 'reStructuredText',
            mediawiki: 'MediaWiki', textile: 'Textile', opml: 'OPML' })[format] || format.toUpperCase();
          const description = descriptions[format] || (!needsPandoc ? '直接导出' : locked ? '需要 Pandoc（未安装）' : 'Pandoc 可用');
          return `<button data-export="${format}" ${locked ? 'disabled aria-disabled="true"' : ''}><strong>${label}</strong><span>${description}</span>${icon('chevron')}</button>`;
        };
        const options = formats.map(formatButton).join('');
        const note = !native
          ? '浏览器预览只支持 HTML 与 PDF（使用系统打印对话框）。PNG、HTML（无样式）和 PDF 页眉页脚需要桌面版。'
          : capabilities.installed
            ? `已检测到 ${escapeHTML(capabilities.version || 'Pandoc')}，全部格式可用。`
            : '未检测到 Pandoc。DOCX / ODT / EPUB / LaTeX / RST 需要安装 Pandoc（macOS 可执行 <code>brew install pandoc</code>，或访问 pandoc.org/installing.html），安装后重启墨页即可解锁。HTML、HTML（无样式）、PNG 与 PDF 始终可用，HTML / TXT / Markdown 也可直接导入。';
        const advanced = native ? `<details class="export-details" id="pdf-settings"><summary>PDF 设置</summary>${pdfExportOptionsHTML(pdfExportConfig())}</details>
          <details class="export-details" id="more-export-formats"><summary>更多格式</summary>
          <div class="export-options">${['html-unstyled', 'zip', ...external].map(formatButton).join('')}</div><p class="dialog-description">${note}</p></details>`
          : `<p class="dialog-description">${note}</p>`;
        const profilePicker = native
          ? `<label class="export-profile-picker"><span>使用导出配置</span><select id="export-profile-select"><option value="">不使用配置</option>${exportProfiles().map(profile => `<option value="${escapeHTML(profile.id)}">${escapeHTML(localizeText(profile.name))} · ${escapeHTML(localizeText(profileFormatLabel(profile.format)))}</option>`).join('')}</select></label>`
          : '';
        showDialog('导出文档', `${profilePicker}<div class="export-options">${options}</div><button class="publish-entry" data-menu-command="publish">${icon('publish')}排版与发布${icon('chevron')}</button>${advanced}`);
        break;
      }
      case 'export-profiles': await openExportProfilesNow(); break;
      case 'shortcuts': await openShortcutsNow(); break;
      case 'pinned-folders-changed':
        prefs = { ...prefs, pinnedFolders: Array.isArray(detail) ? detail : [] };
        drawSidebar();
        break;
      case 'export-format': await exportDocument(String(detail || 'html')); break;
      case 'export-with-previous': await exportWithPrevious(false); break;
      case 'export-overwrite-previous': await exportWithPrevious(true); break;
      case 'print': await printDocumentNow(); break;
      case 'page-setup': openPageSetupNow(); break;
      case 'set-smart-punctuation':
        await setPreferences({ smartPunctuation: prefs.smartPunctuation === detail ? 'off' : detail });
        notify(prefs.smartPunctuation === 'input' ? '已开启输入时转换智能标点' : prefs.smartPunctuation === 'render' ? '已开启渲染时转换智能标点' : '已关闭智能标点转换');
        break;
      case 'reopen-with-encoding': await reopenWithEncodingNow(String(detail || 'UTF-8')); break;
      case 'help-topic': showHelpTopic(String(detail || '')); break;
      case 'settings': {
        customThemes = await api('listThemes');
        const options = [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色'], ['sepia', '纸张'], ...BUILTIN_THEMES, ...customThemes.map(name => [`custom:${name}`, `自定义 · ${name.replace(/\.css$/i, '')}`])];
        showDialog('偏好设置', preferencesHTML(prefs, options, native));
        previewPreferences($('#preferences'));
        if (detail) {
          const nav = $(`#preferences [data-pref-page="${detail}"]`);
          nav?.click();
        }
        break;
      }
      case 'document-menu': showDialog('文档操作', `<div class="menu-list">${[...tabCommands(current()), ['save-as', '另存为…'], ['rename', '重命名 / 移动…'], ['image-root', '设置图片根目录…'], ['reveal', '在文件夹中显示'], ['history', '查看保存历史…'], ['toc', '插入文内目录'], ['task', '插入任务项'], ['quote', '插入引用'], ['trash', `移到${trashName()}`]].map(([key, label]) => `<button data-menu-command="${key}">${label}</button>`).join('')}</div>`); break;
      case 'edit-table': {
        if (!detail?.source) {
          // Invoked from the palette / menu: operate on the table at the caret.
          const head = editor?.caretOffset() ?? 0;
          // Table offsets come from the editor's LF text, which shares its
          // coordinate system with CodeMirror positions (doc.content is the
          // on-disk form and may use CRLF).
          const tables = parseTables(editor?.text() || '');
          const found = tables.find(table => table.start <= head && head <= table.end);
          if (!found) { notify('请先把光标放到表格中，或右键点击表格。', true); break; }
          pendingTable = { from: found.start, to: found.end, table: found };
        } else {
          const tables = parseTables(detail.source);
          const table = tables[detail.index ?? 0];
          if (!table) { notify('未找到可编辑的表格。', true); break; }
          // Widget source and CodeMirror document positions both use one
          // internal character per line break, including CRLF files.
          const toDoc = offset => detail.from + offset;
          pendingTable = { from: toDoc(table.start), to: toDoc(table.end), table };
        }
        renderTableDialog();
        if (!$('#dialog').open) $('#dialog').showModal();
        break;
      }
      case 'emoji': {
        const rows = EMOJI.map(([code, glyph]) => `<button class="emoji-item" data-emoji="${escapeHTML(glyph)}" title="${escapeHTML(code)}" aria-label="${escapeHTML(code)}">${escapeHTML(glyph)}</button>`).join('');
        showDialog('插入表情', `<p class="dialog-description">正文中输入 <code>:smile:</code> 会自动补全为表情；也可以在这里直接挑选。</p><label class="quick-filter"><span class="sr-only">搜索表情</span><input id="emoji-filter" type="search" placeholder="搜索表情名称…" autocomplete="off"></label><div class="emoji-grid" id="emoji-grid">${rows}</div>`);
        $('#emoji-filter').focus();
        break;
      }
      case 'quick-open': {
        const info = folder ? await api('refreshFolder') : null;
        if (info) { folder = info; }
        recentFiles = await api('recentFiles');
        const files = info ? flattenFiles(info.entries) : [];
        // Every open document is listed, saved or not, and wins over the copy
        // of the same file the folder tree would offer.
        const opened = [...documents.values()].map(doc => ({ name: displayName(doc), path: doc.path || '', id: doc.id }));
        const openedPaths = new Set(opened.map(doc => doc.path).filter(Boolean));
        // Recent files are searchable too, including ones outside the folder.
        const recent = recentFiles.filter(file => !openedPaths.has(file.path) && !files.some(entry => entry.path === file.path));
        quickFiles = [...opened, ...recent.map(file => ({ ...file, recent: true })), ...files.filter(file => !openedPaths.has(file.path))];
        showDialog('命令面板', `<label class="quick-filter">${icon('search')}<span class="sr-only">搜索命令或文件</span><input id="quick-filter" type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="quick-results" placeholder="搜索命令或文件…" autocomplete="off"></label><div class="menu-list quick-list" id="quick-results" role="listbox" aria-label="命令和文件"></div><p class="palette-hint">↑ ↓ 选择 · Enter 执行 · Esc 关闭</p>`);
        quickOpenResults();
        $('#quick-filter').focus();
        break;
      }
      case 'rename': {
        const doc = current();
        if (!doc) break;
        await documentOperation(doc, async () => {
          await flush(doc);
          const before = doc.path;
          const result = await api('renameDocument', doc.id);
          if (!result) return;
          await applySavedDocument(doc, result);
          if (before && result.path !== before) await offerLinkRepair({ before, after: result.path, documents, showDialog, notify, flush, api });
          if (result.warnings?.length) notify(result.warnings.join('\n'), true);
        });
        break;
      }
      case 'reveal': await api('revealDocument', activeId); break;
      case 'history': {
        const entries = await api('listHistory', activeId);
        selectedHistory = null;
        const list = entries.length
          ? entries.map(entry => `<button class="history-item" data-history="${escapeHTML(entry.name)}" data-history-dir="${escapeHTML(entry.dir)}"><strong>${escapeHTML(entry.label)}</strong><span>${escapeHTML(entry.hint || (entry.legacy ? '旧版历史记录' : '当前文件'))}</span></button>`).join('')
          : '<div class="empty-state"><p>暂无历史版本</p><small>对已保存文档做修改并再次保存时，会自动保留上一版本。</small></div>';
        showDialog('保存历史', `<p class="dialog-description">选择版本可预览内容；恢复会替换当前文档并标记为未保存，确认后请自行保存。</p><div class="history-list">${list}</div><pre class="history-preview" id="history-preview" hidden></pre><div class="dialog-actions"><button data-menu-command="history-folder">在文件管理器中查看</button><button id="compare-history" data-menu-command="compare-history" disabled>与当前版本对比</button><button class="primary" id="restore-history" data-menu-command="restore-history" disabled>恢复此版本</button></div>`);
        break;
      }
      case 'restore-history': {
        if (!selectedHistory) break;
        const content = await api('readHistory', selectedHistory.dir, selectedHistory.name);
        current()?.editor.setContent(content);
        selectedHistory = null;
        break;
      }
      case 'compare-history': {
        if (!selectedHistory) break;
        const previous = await api('readHistory', selectedHistory.dir, selectedHistory.name);
        const now = current()?.content || '';
        const { rows, approximate } = compareLines(previous, now);
        showDialog('版本对比', `<p class="dialog-description">− 表示历史版本独有，+ 表示当前版本新增。${approximate ? POSITIONAL_DIFF_NOTE : ''}</p><div class="diff-view" role="table" aria-label="版本差异"></div><p id="diff-progress" role="status"></p><div class="dialog-actions"><button id="diff-more">继续显示</button><button data-menu-command="history">返回历史列表</button><button class="primary" data-dismiss>关闭</button></div>`);
        const list = $('#dialog .diff-view');
        const progress = $('#dialog #diff-progress');
        const more = $('#dialog #diff-more');
        let shown = 0;
        const append = () => {
          const next = Math.min(shown + 3000, rows.length);
          list.insertAdjacentHTML('beforeend', renderDiffRows(rows, shown, next));
          shown = next;
          progress.textContent = `已显示 ${shown} / ${rows.length} 条`;
          more.hidden = shown === rows.length;
        };
        more.addEventListener('click', append);
        append();
        break;
      }
      case 'reopen-closed': await openDocuments(await api('reopenClosed')); break;
      case 'trash': {
        const doc = current();
        if (!doc) return;
        if (!doc.path) { notify('这篇还没保存成文件，不能移到废纸篓。', true); return; }
        await flush(doc);
        const result = await api('trashDocument', doc.id);
        if (result) { Object.assign(doc, result, { savedContent: '' }); updateChrome(); }
        break;
      }
      case 'help': showDialog('写作从这里开始', '<div class="help-text"><p>行首输入 <kbd>/</kbd> 选择标题、清单、表格和代码块。在已保存的文稿中输入 <kbd>[[</kbd> 可引用其他文稿，输入 <kbd>[[文稿名#</kbd> 可选择其中的标题。</p><p>从写作台打开草稿、收藏和续写提示。点击底部字数查看写作统计。在「导出 → 排版与发布」预览文章和图文卡片。</p><p>输入 Markdown。离开当前段落后，文字会显示排版；点击排版内容可以继续编辑。正在编辑的段落也保持排版外观，只有把光标移到 <code>#</code>、<code>**</code> 等语法字符旁边时，它们才会显现以便修改。</p><p><kbd>⌘ / Ctrl + S</kbd> 保存 · <kbd>⌘ / Ctrl + F</kbd> 查找与替换 · <kbd>⌘ / Ctrl + /</kbd> 源码模式。</p><p>单击表格单元格即可直接输入，<kbd>Tab</kbd> / <kbd>Shift+Tab</kbd> 在单元格间跳转，<kbd>Enter</kbd> 新增一行；拖动表头右边缘可调整列宽并随文档保存。右键或 <kbd>Alt</kbd> + 单击表格可打开图形化编辑器，命令面板中也能搜索「表格图形化编辑」。</p><p>图片会复制到文档旁的 assets 文件夹。文件保存时会检查磁盘版本，避免覆盖其他程序的修改。</p><p>HTML、HTML（无样式）、PNG 与 PDF 可直接导出；PDF 可配置页眉页脚、页码、纸张和页边距预设。其他格式需要系统中安装 Pandoc。</p><p>已支持整篇上下文渲染（脚注、引用式链接、文内目录、YAML 属性、警示块）、点击排版内容定位到源码字符、跨块拖选、复制为 Markdown / HTML、命令面板、文章列表、自定义 CSS 主题、公式与标题编号、保存历史与外部修改提示。按 ⌘/Ctrl+P 打开命令面板，可搜索命令与文件；双击图片可放大查看；代码块右上角可一键复制。</p></div>'); break;
      case 'system-open': await openDocuments(await api('drainPending')); break;
      case 'quit': {
        // Acknowledge first: the main process then stops its five second
        // fallback, so a native save prompt may wait for the user indefinitely.
        if (quitting) break;
        quitting = true;
        let finished = false;
        try {
          await api('quitAck');
          await saveSession(true);
          const active = activeId;
          const files = [];
          let activePath = null;
          for (const id of [...documents.keys()]) {
            const closed = await closeDocument(id, false, true);
            if (!closed) return;
            if (closed.path) {
              files.push(closed.path);
              if (id === active) activePath = closed.path;
            }
          }
          await api('saveSession', { folder: folder?.path || null, files, active: activePath });
          await api('finishQuit');
          finished = true;
        } finally {
          if (!finished) {
            quitting = false;
            await saveSession(true);
            await api('cancelQuit').catch(() => {});
          }
        }
        break;
      }
    }
  } catch (error) { notify(error.message, true); }
}

// Rendered Markdown is document content, not application chrome.
document.addEventListener('click', async event => {
  const target = event.target;
  const fromDocument = !!target?.closest?.('.md-widget, .prose');
  // The code block copy button is the only application control that lives
  // inside rendered Markdown. Document content cannot forge it: the reserved
  // attributes are stripped from the sanitized HTML (src/markdown.js) before
  // this button is inserted, so the check below is a second layer only.
  const copy = target?.closest?.('[data-copy-code]');
  if (copy) {
    if (!(copy instanceof HTMLButtonElement) || !copy.classList.contains('code-copy')) return;
    if (copy.hasAttribute('aria-busy')) return;
    copy.setAttribute('aria-busy', 'true');
    clearTimeout(copy.resetTimer);
    copy.removeAttribute('data-done');
    copy.textContent = '复制';
    const code = copy.closest('pre')?.querySelector('code')?.textContent || '';
    try {
      await api('writeClipboard', { text: code });
      copy.textContent = '已复制';
      copy.dataset.done = '';
      notify('代码已复制到剪贴板');
      copy.resetTimer = setTimeout(() => {
        copy.removeAttribute('data-done');
        copy.textContent = '复制';
      }, 1600);
    } catch (error) { notify(`复制失败，点击复制可重试。${error.message}`, true); }
    finally { copy.removeAttribute('aria-busy'); }
    return;
  }
  // A rendered document may only navigate its own source: [TOC] / footnote
  // links carry data-line, and Cmd/Ctrl+click opens a real link. Everything
  // else (data-command, data-menu-command, data-path, data-export, …) is
  // ignored there, so a document can never drive the application.
  if (fromDocument) {
    const line = target.closest('[data-line]');
    if (line) { event.preventDefault(); current()?.editor.jump(Number(line.dataset.line)); return; }
    const anchor = target.closest('a');
    if (!anchor) return;
    event.preventDefault();
    const href = anchor.getAttribute('href') || '';
    const parsed = splitLinkTarget(href);
    // A local document link or a `#anchor` follows the click, the way a link on
    // a page does; an external URL still needs the modifier so a stray click in
    // the text cannot launch a browser.
    if (parsed.kind === 'anchor' || parsed.kind === 'local') await navigateLink(href);
    else if (event.metaKey || event.ctrlKey) await navigateLink(href);
    return;
  }
  if (target.closest('[data-sidebar-dismiss]')) { dismissCompactSidebar(); return; }
  const command = target?.closest?.('[data-command]');
  if (command) {
    if (command.matches('.save-button[aria-busy="true"]') && current()?.savingContent === current()?.content) return;
    await runCommand(command.dataset.command);
    return;
  }
  const tableOp = target?.closest?.('[data-table-op]');
  if (tableOp) { tableOperation(tableOp.dataset.tableOp, Number(tableOp.dataset.index)); return; }
  const quick = target?.closest?.('[data-quick-path], [data-quick-command], [data-quick-document]');
  if (quick) { $('#dialog').close(); await runQuickItem(quick); return; }
  const emoji = event.target.closest('[data-emoji]');
  if (emoji) { $('#dialog').close(); current()?.editor.insert(emoji.dataset.emoji); return; }
  const imageAction = event.target.closest('[data-image-action]');
  if (imageAction) {
    $('#context-menu').hidden = true;
    if (!imageContext) return;
    const { src, alt, id, renderedSrc, imageRoot } = imageContext;
    try {
      switch (imageAction.dataset.imageAction) {
        case 'copy-image': await api('copyImage', id, src, imageRoot); notify('图片已复制到剪贴板'); break;
        case 'copy-path': await api('copyImagePath', id, src, imageRoot); notify('图片路径已复制到剪贴板'); break;
        case 'copy-markdown': await api('writeClipboard', { text: markdownImage(alt, src) }); notify('Markdown 图片语法已复制'); break;
        case 'preview': showDialog('图片预览', `<img class="lightbox-image" src="${escapeHTML(renderedSrc)}" alt="${escapeHTML(alt)}">`); break;
        case 'reveal': await api('imageReveal', id, src, imageRoot ?? null); notify('已在文件管理器中显示图片'); break;
        case 'switch-syntax': switchImageSyntax({ src, alt }); break;
        case 'copy-to': {
          const reference = await api('imageCopyTo', id, src, imageRoot ?? null);
          if (reference) { rewriteImageReferences([[src, reference]]); notify('图片已复制到所选文件夹'); }
          break;
        }
        case 'move-to': {
          const reference = await api('imageMoveTo', id, src, imageRoot ?? null);
          if (reference) { rewriteImageReferences([[src, reference]]); notify('图片已移动并更新引用'); }
          break;
        }
        case 'delete-file': {
          const done = await api('imageDelete', id, src, imageRoot ?? null);
          if (done) notify('图片文件已移到废纸篓');
          break;
        }
        case 'upload': await uploadImageRefs([src]); break;
      }
    } catch (error) { notify(error.message, true); }
    return;
  }
  // The preferences picker fills the field in place instead of closing the
  // dialog, so a chosen folder can still be confirmed with the form.
  const pickImageRoot = event.target.closest('[data-pick-image-root]');
  if (pickImageRoot) {
    try {
      const picked = await api('chooseImageRoot');
      const input = document.querySelector('#preferences [name="imageRoot"]');
      if (picked && input) input.value = picked.directory;
    } catch (error) { notify(error.message, true); }
    return;
  }
  const profileSelect = target?.closest?.('[data-profile-select]');
  if (profileSelect) {
    editingExportProfileId = profileSelect.dataset.profileSelect;
    renderExportProfilesDialog(editingExportProfileId);
    return;
  }
  const profileAction = target?.closest?.('[data-profile-action]');
  if (profileAction) {
    const action = profileAction.dataset.profileAction;
    await queueExportProfileAction(async () => {
      if (action === 'new') await createNewExportProfile();
      else if (action === 'duplicate') await duplicateExportProfile();
      else if (action === 'delete') await deleteExportProfile();
      else if (action === 'save') await saveExportProfileFromForm();
      else if (action === 'export') await exportWithProfileForm();
    });
    return;
  }
  const shortcutReset = target?.closest?.('[data-shortcut-reset]');
  if (shortcutReset) { await resetShortcutOverride(shortcutReset.dataset.shortcutReset); return; }
  const shortcutAction = target?.closest?.('[data-shortcut-action]');
  if (shortcutAction) {
    const action = shortcutAction.dataset.shortcutAction;
    if (action === 'save') await saveShortcutOverrides();
    else if (action === 'reset-all') await resetAllShortcutOverrides();
    return;
  }
  const menu = event.target.closest('[data-menu-command]'); if (menu) { $('#dialog').close(); await runCommand(menu.dataset.menuCommand); return; }
  const externalAction = event.target.closest('[data-external-action]');
  if (externalAction) { await resolveExternalPrompt(externalAction.dataset.externalAction); return; }
  const dismiss = event.target.closest('[data-dismiss]'); if (dismiss) { $('#dialog').close(); return; }
  const historyItem = event.target.closest('[data-history]');
  if (historyItem) {
    try {
      selectedHistory = { dir: historyItem.dataset.historyDir, name: historyItem.dataset.history };
      const content = await api('readHistory', selectedHistory.dir, selectedHistory.name);
      const preview = $('#history-preview');
      preview.hidden = false;
      preview.textContent = content.slice(0, 4000);
      $('#restore-history').disabled = false;
      $('#compare-history').disabled = false;
      for (const el of document.querySelectorAll('[data-history]')) el.classList.toggle('selected', el === historyItem);
    } catch (error) { notify(error.message, true); }
    return;
  }
  const pdfPresetAction = target?.closest?.('[data-pdf-preset-action]');
  if (pdfPresetAction) {
    const action = pdfPresetAction.dataset.pdfPresetAction;
    if (action === 'save') await savePdfPreset();
    else if (action === 'delete') await deletePdfPreset();
    else if (action === 'reset') {
      const defaults = defaultPdfExport();
      $('#pdf-header').value = defaults.header;
      $('#pdf-footer').value = defaults.footer;
      $('#pdf-page-numbers').checked = defaults.pageNumbers;
      $('#pdf-page-size').value = defaults.pageSize;
      $('#pdf-landscape').checked = defaults.landscape;
      $('#pdf-margins').value = defaults.margins;
      $('#pdf-preset-name').value = '';
      refreshPdfPresetSelect('');
    }
    return;
  }
  const exported = target?.closest?.('[data-export]');
  if (exported) {
    if (busy) return; busy = true; exported.disabled = true; exported.setAttribute('aria-busy', 'true');
    try { await exportDocument(exported.dataset.export); $('#dialog').close(); } catch (error) { notify(error.message, true); } finally { busy = false; exported.disabled = false; exported.removeAttribute('aria-busy'); } return;
  }
  const writingNote = target?.closest?.('[data-writing-note-action]');
  if (writingNote) {
    try { await writingNoteAction(writingNote); } catch (error) { notify(error.message, true); }
    return;
  }
  const side = target?.closest?.('[data-side]');
  if (side) {
    if (sideMode === side.dataset.side) return;
    sideMode = side.dataset.side;
    const panel = $('#side-content');
    if (event.detail && !reduceMotion.matches && panel.startViewTransition) {
      // Keep the tabs clickable while the outgoing panel is still visible.
      const transition = panel.startViewTransition(drawSidebar);
      transition.ready.catch(() => {});
    } else drawSidebar();
    return;
  }
  const close = target?.closest?.('[data-close]');
  if (close) {
    const list = close.closest('#open-documents, #document-tabs');
    try {
      const closed = await closeDocument(close.dataset.close);
      if (closed && document.activeElement === document.body) {
        if (event.detail === 0 || $('.main-pane').inert) list?.querySelector('[aria-selected="true"], [aria-current="true"]')?.focus();
        else current()?.editor.view.focus();
      }
    } catch (error) { notify(error.message, true); }
    return;
  }
  const tab = target?.closest?.('[data-document]');
  if (tab) {
    const stayInTablist = event.detail === 0 && tab.getAttribute('role') === 'tab';
    dismissCompactSidebar();
    activate(tab.dataset.document, !stayInTablist);
    if (stayInTablist) $('#document-tabs [aria-selected="true"]').focus();
    return;
  }
  const searchHit = target?.closest?.('[data-search-hit]'); if (searchHit) { dismissCompactSidebar(); await openSearchHit(searchHit); return; }
  const fileOp = target?.closest?.('[data-file-op]');
  if (fileOp) { await runFileOperation(fileOp.dataset.fileOp, null, true); return; }
  const file = target?.closest?.('[data-path]');
  if (file) {
    try {
      const openedId = await openDocuments(await api('openDocument', file.dataset.path));
      if (openedId && openedId === activeId) {
        dismissCompactSidebar();
        focusActiveEditor(openedId);
      }
    } catch (error) { notify(error.message, true); }
    return;
  }
  const line = target?.closest?.('[data-line]'); if (line) { event.preventDefault(); dismissCompactSidebar(); current()?.editor.jump(Number(line.dataset.line)); return; }
});
document.addEventListener('submit', async event => {
  if (event.target.id === 'export-profile-form') {
    event.preventDefault();
    await saveExportProfileFromForm();
    return;
  }
  if (event.target.id === 'page-setup-form') {
    event.preventDefault();
    const form = event.target;
    const patch = {
      pdfExport: {
        pageSize: form.elements.pageSize.value,
        landscape: form.elements.orientation.value === 'landscape',
        margins: form.elements.margins.value,
        header: form.elements.header.value,
        footer: form.elements.footer.value,
        pageNumbers: form.elements.pageNumbers.checked
      }
    };
    try {
      await setPreferences(patch);
      $('#dialog').close();
      notify('页面设置已保存，打印与 PDF 导出将使用新设置。');
    } catch (error) { notify(error.message, true); }
    return;
  }
  // Document content cannot forge the preferences form and change app settings.
  if (event.target.id !== 'preferences' || event.target.closest('.prose')) return;
  event.preventDefault();
  const patch = {};
  for (const element of event.target.elements) {
    const name = element.name;
    if (!name || element.disabled) continue;
    if (element.type === 'checkbox') patch[name] = element.checked;
    else if (element.type === 'number') { const value = Number(element.value); if (Number.isFinite(value)) patch[name] = value; }
    else patch[name] = element.value;
  }
  if ('imageRoot' in patch) patch.imageRoot = String(patch.imageRoot ?? '').trim();
  if ('pandocPath' in patch) patch.pandocPath = String(patch.pandocPath ?? '').trim();
  if ('picgoPath' in patch) patch.picgoPath = String(patch.picgoPath ?? '').trim();
  if ('indentSize' in patch) patch.indentSize = Number(patch.indentSize) || 2;
  if ('fileTreePatterns' in patch) {
    const patterns = String(patch.fileTreePatterns || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const invalid = patterns.find(pattern => pattern.length > 200 || /^!+\s*$/.test(pattern) || (pattern.match(/\[/g) || []).length !== (pattern.match(/\]/g) || []).length);
    if (invalid) { notify(`自定义规则格式不正确：${invalid.slice(0, 40)}`, true); return; }
    patch.fileTreePatterns = patterns;
  }
  if (!native) for (const key of ['keepDrafts', 'pasteWebP', 'imageByDocument']) delete patch[key];
  try { await setPreferences(patch); $('#dialog').close(); } catch (error) { notify(error.message, true); }
});
document.addEventListener('click', event => {
  const page = event.target.closest?.('[data-pref-page]');
  if (!page) return;
  const form = page.closest('#preferences');
  const section = form?.querySelector(`[data-pref-section="${page.dataset.prefPage}"]`);
  if (!section) return;
  form.querySelectorAll('[data-pref-page]').forEach(tab => tab.classList.toggle('selected', tab === page));
  section.scrollIntoView({ block: 'start', behavior: 'smooth' });
});
$('#file-filter').addEventListener('input', drawSidebar);
document.addEventListener('input', event => {
  if (event.target.id === 'folder-search-input') {
    searchState.query = event.target.value;
    scheduleSearch();
    return;
  }
  if (event.target.id === 'quick-filter') quickOpenResults(event.target.value);
  if (event.target.id === 'emoji-filter') {
    const needle = event.target.value.trim().toLowerCase();
    for (const item of document.querySelectorAll('[data-emoji]')) item.hidden = !!needle && !item.title.toLowerCase().includes(needle);
  }
});
document.addEventListener('change', event => {
  if (event.target.id === 'export-profile-select') {
    const id = event.target.value;
    if (!id) return;
    const profile = exportProfiles().find(entry => entry.id === id);
    if (!profile) return;
    const select = event.target;
    select.disabled = true;
    $('#dialog').close();
    exportDocument(profile.format, { profile })
      .catch(error => notify(error.message, true))
      .finally(() => { select.disabled = false; });
    return;
  }
  if (event.target.id === 'pdf-preset-select') {
    applyPdfPreset(event.target.value);
    return;
  }
  const option = event.target.closest?.('[data-search-option]');
  if (option) {
    searchState[option.dataset.searchOption] = option.checked;
    scheduleSearch(0);
    return;
  }
  const select = event.target.closest?.('[data-align]');
  if (!select || !pendingTable || !select.closest('#dialog')) return;
  collectTableCells();
  pendingTable.table = setAlignment(pendingTable.table, Number(select.dataset.align), select.value || null);
  renderTableDialog();
});
document.addEventListener('inkstone:table-edit', event => runCommand('edit-table', event.detail));
// A link inside a rendered block. The widget sends this instead of relying on
// the `click` event, because clicking it already turned the block into source
// lines. Web links keep needing Cmd/Ctrl so a stray click cannot open a browser.
document.addEventListener('inkstone:open-link', event => {
  const detail = event.detail || {};
  if (splitLinkTarget(detail.href).kind === 'external' && !detail.modifier) return;
  navigateLink(detail.href).catch(error => notify(error.message, true));
});
document.addEventListener('inkstone:table-width', event => {
  const doc = current();
  const detail = event.detail;
  if (!doc || !detail) return;
  // Same reason as edit-table: widths and the caret share the editor's LF
  // coordinates, never the CRLF ones of the serialized disk text.
  const text = doc.editor.text();
  const tables = parseTables(text);
  const index = tables.findIndex(table => table.start <= detail.absoluteStart && detail.absoluteStart < table.end);
  if (index < 0) return;
  doc.editor.applyChange(columnWidthEdit(text, index, detail.widths));
});
// Dragging a row grip or a column grip rewrites that table (and its stored
// widths) in one transaction, so a single undo puts the original back. The
// event may arrive long after the drag started, so it is applied only to the
// document and block it was measured in.
document.addEventListener('inkstone:table-move', event => {
  const doc = current();
  const detail = event.detail;
  if (!doc || !detail) return;
  // Another document became active while the pointer was down.
  if (!detail.documentId || detail.documentId !== doc.id) return;
  const text = doc.editor.text();
  const blockEnd = detail.blockFrom + String(detail.blockSource ?? '').length;
  // The block moved or changed since it was typeset (typing, reload, undo).
  if (text.slice(detail.blockFrom, blockEnd) !== detail.blockSource) return;
  // Table boundaries come from the renderer's own token map, not from the
  // row scan: a heading such as `# H | Q` under a table is a separate block.
  const ranges = tableSourceRanges(text);
  const inBlock = ranges.filter(range => range.start >= detail.blockFrom && range.end <= blockEnd);
  // A block can hold native HTML tables, which render as `<table>` but have no
  // Markdown source. When the widget's DOM table count differs from the block's
  // GFM table count the two index spaces cannot be matched safely, so a drag on
  // any table of that block is refused instead of editing its neighbour.
  if (inBlock.length !== detail.domTables) return;
  const block = inBlock[detail.tableIndex];
  if (!block) return;
  const index = ranges.indexOf(block);
  if (index < 0) return;
  const changes = tableMoveEdit(text, index, detail.kind, detail.from, detail.slot, block);
  if (!changes.length) return;
  doc.editor.applyReorder(changes);
});
// Command palette keyboard navigation.
document.addEventListener('keydown', event => {
  if (!$('#dialog').open || !$('#quick-results') || event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    $('#dialog').close();
    return;
  }
  const items = quickItems();
  if (event.key === 'ArrowDown') { event.preventDefault(); quickIndex = Math.min(items.length - 1, quickIndex + 1); highlightQuick(); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); quickIndex = Math.max(0, quickIndex - 1); highlightQuick(); }
  else if (event.key === 'Tab' && items.length) { event.preventDefault(); quickIndex = (quickIndex + (event.shiftKey ? -1 : 1) + items.length) % items.length; highlightQuick(); }
  else if (event.key === 'Enter' && items.length) {
    event.preventDefault();
    const chosen = items[quickIndex];
    if (chosen) { $('#dialog').close(); runQuickItem(chosen); }
  }
});
function moveTabFocus(event) {
  const list = event.currentTarget;
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const index = tabs.indexOf(event.target);
  const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
  if (index < 0 || next === undefined) return;
  event.preventDefault();
  if (tabs[next].dataset.side) {
    sideMode = tabs[next].dataset.side;
    drawSidebar();
  } else activate(tabs[next].dataset.document);
  list.querySelector('[aria-selected="true"]').focus();
}
$('.sidebar-tabs').addEventListener('keydown', moveTabFocus);
$('#document-tabs').addEventListener('keydown', moveTabFocus);
$('#writing-sidebar').addEventListener('keydown', event => {
  if (!compactSidebarOpen || $('#dialog').open || event.isComposing) return;
  if (event.key === 'Escape') { event.preventDefault(); dismissCompactSidebar(); return; }
  if (event.key !== 'Tab') return;
  const controls = [...event.currentTarget.querySelectorAll('button, input, summary, [tabindex]')]
    .filter(node => node.tabIndex >= 0 && !node.disabled && node.checkVisibility());
  const boundary = event.shiftKey ? controls[0] : controls.at(-1);
  if (document.activeElement === boundary) {
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
});
$('#sidebar-resizer').addEventListener('keydown', event => {
  const delta = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
  if (!delta || !prefs) return;
  event.preventDefault();
  setPreferences({ sidebarWidth: Math.max(180, Math.min(480, prefs.sidebarWidth + delta)) }).catch(error => notify(error.message, true));
});
$('#sidebar-resizer').addEventListener('pointerdown', event => {
  if (!prefs || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  const startX = event.clientX, startWidth = Number(prefs.sidebarWidth) || 240;
  const handle = event.currentTarget;
  handle.setPointerCapture(event.pointerId);
  let width = startWidth;
  const drag = new AbortController();
  const options = { signal: drag.signal };
  handle.addEventListener('pointermove', move => {
    if (move.pointerId !== event.pointerId) return;
    width = Math.round(Math.max(180, Math.min(480, startWidth + move.clientX - startX)));
    document.documentElement.style.setProperty('--sidebar-width', `${width}px`);
    handle.setAttribute('aria-valuenow', width);
  }, options);
  const finish = end => {
    if (end.type === 'keydown' ? end.key !== 'Escape' : end.pointerId !== event.pointerId) return;
    drag.abort();
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    if (end.type === 'pointerup') {
      setPreferences({ sidebarWidth: width }).catch(error => notify(error.message, true));
    } else {
      document.documentElement.style.setProperty('--sidebar-width', `${startWidth}px`);
      handle.setAttribute('aria-valuenow', startWidth);
    }
  };
  handle.addEventListener('pointerup', finish, options);
  handle.addEventListener('lostpointercapture', finish, options);
  document.addEventListener('keydown', finish, options);
});

// Only highlight drops supported by the editor's image insertion handler.
const editorHost = $('#editor-host');
const clearImageDrop = () => editorHost.classList.remove('image-drop');
editorHost.addEventListener('dragover', event => {
  if ([...event.dataTransfer.items].some(item => item.kind === 'file' && item.type.startsWith('image/'))) {
    event.preventDefault();
    editorHost.classList.add('image-drop');
  }
});
editorHost.addEventListener('dragleave', event => {
  if (!editorHost.contains(event.relatedTarget)) clearImageDrop();
});
document.addEventListener('drop', clearImageDrop, true);
document.addEventListener('dragend', clearImageDrop);
window.addEventListener('blur', clearImageDrop);

// Files → "When drop file / folder into Typora window": dropped local files
// and folders are opened, inserted as links or imported depending on the
// preference. Image-only drops stay with the editor's image handler.
const dropFilePath = file => (typeof file?.path === 'string' && file.path) || (native ? bridge.filePath?.(file) || '' : '');
const dragFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
const dragHasImages = event => [...(event.dataTransfer?.items || [])].some(item => item.kind === 'file' && item.type.startsWith('image/'));
const dragHasNonImages = event => [...(event.dataTransfer?.items || [])].some(item => item.kind === 'file' && !item.type.startsWith('image/'));
if (native) {
  document.addEventListener('dragover', event => {
    if (!dragFiles(event) || (dragHasImages(event) && !dragHasNonImages(event))) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }, true);
  document.addEventListener('drop', async event => {
    const files = [...(event.dataTransfer?.files || [])].filter(file => !file.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    const mode = prefs?.dropBehavior || 'open';
    for (const file of files) {
      const candidate = dropFilePath(file);
      if (!candidate) { notify('无法读取拖入文件的路径。', true); continue; }
      try {
        const info = await api('pathKind', candidate);
        if (info.kind === 'missing') { notify(`路径不存在：${candidate}`, true); continue; }
        if (mode === 'insert-link') {
          const doc = current();
          if (!doc) { notify('请先打开一个文档。', true); break; }
          const link = await api('dropLink', doc.id, info.path, info.kind);
          doc.editor.insert(link);
          await flush(doc);
        } else if (mode === 'import') {
          if (info.kind !== 'file') { notify('只能导入文件；文件夹请在“拖入时”选择“在墨页中打开”。', true); continue; }
          const record = await api('importPath', info.path);
          if (record) await addDocument(record, true);
        } else if (info.kind === 'folder') {
          const opened = await api('openFolderPath', info.path);
          if (opened) { folder = opened; refreshSearch(); sideMode = 'files'; setSidebarVisible(true); drawSidebar(); saveSession(); }
        } else if (info.kind === 'file') {
          await openDocuments(await api('openPath', info.path));
        } else {
          notify(`无法打开：${candidate}`, true);
        }
      } catch (error) { notify(error.message, true); }
    }
  }, true);
}

$('#dialog').addEventListener('click', event => {
  if (event.target !== event.currentTarget) return;
  const rect = event.currentTarget.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.currentTarget.close();
});
// Any dialog closing is the moment a queued external-change prompt may appear.
$('#dialog').addEventListener('close', () => {
  const purpose = dialogPurpose;
  dialogPurpose = null;
  if (closingForAction) { closingForAction = false; showNextExternalPrompt(); return; }
  if (purpose === 'external' && externalPrompt) {
    // Dismissed without choosing: keep the local text (the next save overwrites).
    const [id] = externalPrompt.split(':');
    externalPrompt = null;
    api('acceptExternalChange', id).catch(() => {});
    notify('已保留本地内容。下一次保存会覆盖磁盘版本。');
  }
  showNextExternalPrompt();
});
// Right-clicking a rendered image exposes Typora-style copy actions.
const assetRootOf = url => {
  try { return new URL(url).searchParams.get('root'); } catch { return null; }
};
document.addEventListener('contextmenu', event => {
  const image = event.target.closest('.md-widget img');
  const menu = $('#context-menu');
  const tree = event.target.closest('[data-tree-path]');
  if (!image && tree && !tree.closest('.prose')) {
    // The file tree owns a native menu; naming and confirmations stay in the
    // renderer's dialogs because a native menu cannot take text input.
    event.preventDefault();
    menu.hidden = true;
    const target = tree.dataset.treePath;
    const isDirectory = tree.dataset.treeKind === 'folder';
    api('fileMenu', target, isDirectory)
      .then(result => { if (result) return runFileOperation(result.action, result.path, result.isDirectory); return null; })
      .catch(error => notify(error.message, true));
    return;
  }
  if (!image) { menu.hidden = true; return; }
  event.preventDefault();
  imageContext = {
    src: image.dataset.mdSrc || '', alt: image.alt || '', id: activeId,
    renderedSrc: image.getAttribute('src') || '',
    // The root that this exact image was rendered with. An edit to the front
    // matter reaches the picture before the 500 ms document flush.
    imageRoot: assetRootOf(image.getAttribute('src') || '')
  };
  menu.innerHTML = [
    ['copy-image', '复制图片'], ['copy-path', '复制图片路径'],
    ['copy-markdown', '复制 Markdown 图片语法'], ['preview', '放大预览'],
    ['reveal', '打开图片位置'], ['switch-syntax', '切换图片语法'],
    ['copy-to', '复制图片到…'], ['move-to', '重命名 / 移动图片到…'], ['delete-file', '删除图片文件'], ['upload', '上传图片']
  ].map(([action, label]) => `<button role="menuitem" data-image-action="${action}">${label}</button>`).join('');
  translateDom(menu);
  menu.style.left = `${Math.min(event.clientX, window.innerWidth - 210)}px`;
  menu.style.top = `${Math.min(event.clientY, window.innerHeight - 170)}px`;
  menu.hidden = false;
});
document.addEventListener('mousedown', event => {
  if (!event.target.closest('#context-menu')) $('#context-menu').hidden = true;
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') $('#context-menu').hidden = true; });
document.addEventListener('dblclick', event => {
  const image = event.target.closest('.md-widget img');
  if (!image) return;
  const src = image.getAttribute('src') || '';
  showDialog('图片预览', `<img class="lightbox-image" src="${escapeHTML(src)}" alt="${escapeHTML(image.alt || '')}">`);
});
// Dragging an outline entry reorders the whole section in the source, so the
// change stays undoable and never leaves the rendered view out of sync.
let draggedSection = null;
const clearDragMarks = () => { for (const el of document.querySelectorAll('.outline-item.dragging, .outline-item.drop-target')) el.classList.remove('dragging', 'drop-target'); };
document.addEventListener('dragstart', event => {
  const item = event.target.closest('[data-section]');
  if (!item || item.closest('.prose')) return;
  draggedSection = Number(item.dataset.section);
  item.classList.add('dragging');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(draggedSection));
});
document.addEventListener('dragend', () => { draggedSection = null; clearDragMarks(); });
document.addEventListener('dragover', event => {
  const item = event.target.closest('[data-section]');
  if (!item || item.closest('.prose') || draggedSection === null) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  for (const el of document.querySelectorAll('.outline-item.drop-target')) el.classList.remove('drop-target');
  item.classList.add('drop-target');
});
document.addEventListener('drop', event => {
  const item = event.target.closest('[data-section]');
  if (!item || item.closest('.prose') || draggedSection === null) return;
  event.preventDefault();
  const target = Number(item.dataset.section);
  const doc = current();
  if (doc && target !== draggedSection) {
    const next = moveSection(doc.content, draggedSection, target);
    if (next !== doc.content) { doc.editor.setContent(next); notify('章节顺序已调整，可用 ⌘/Ctrl+Z 撤销'); }
  }
  draggedSection = null;
  clearDragMarks();
});
document.addEventListener('keydown', event => {
  const input = event.target?.closest?.('[data-shortcut-input]');
  if (input) {
    if (event.isComposing) return;
    if (event.key === 'Escape') { input.blur(); return; }
    if (event.key === 'Tab') return;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    const functionKey = /^F([1-9]|1\d|2[0-4])$/.test(event.key);
    if (!event.metaKey && !event.ctrlKey && !event.altKey && !functionKey) return;
    const parts = [];
    if (event.metaKey) parts.push('Cmd');
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    let key = event.key;
    if (key === ' ') key = 'Space';
    else if (key === 'ArrowUp') key = 'Up';
    else if (key === 'ArrowDown') key = 'Down';
    else if (key === 'ArrowLeft') key = 'Left';
    else if (key === 'ArrowRight') key = 'Right';
    else if (key === 'Enter') key = 'Enter';
    else if (key === 'Backspace') key = 'Backspace';
    else if (key === 'Delete') key = 'Delete';
    else if (key === 'Home' || key === 'End' || key === 'Escape') return;
    else if (key.length === 1) key = key.toUpperCase();
    else if (functionKey) key = key.toUpperCase();
    else return;
    event.preventDefault();
    input.value = [...parts, key].join('+');
    input.dataset.unbound = 'false';
    return;
  }
  if (native || !(event.metaKey || event.ctrlKey) || event.isComposing || $('#dialog').open) return;
  const command = { s: event.shiftKey ? 'save-as' : 'save', o: event.shiftKey ? 'folder' : 'open', p: 'quick-open', n: 'new', '/': 'source', ',': 'settings' }[event.key.toLowerCase()];
  if (command) { event.preventDefault(); runCommand(command); }
});
bridge.onCommand(runCommand);
bridge.onExternalChange((id, kind) => { handleExternalChange(id, kind).catch(error => notify(error.message, true)); });
window.addEventListener('beforeunload', event => { if (!native && [...documents.values()].some(d => d.dirty)) { event.preventDefault(); event.returnValue = ''; } });
try {
  const initial = await api('bootstrap'); prefs = initial.preferences; applyPreferences();
  capabilities = await api('capabilities').catch(() => capabilities);
  appPlatform = initial.platform;
  if (initial.titleBar) titleBarInfo = { ...titleBarInfo, ...initial.titleBar };
  sizeTitleBar();
  document.body.classList.toggle('frameless', native && appPlatform === 'darwin');
  // Windows / Linux: the topbar is the title bar, and the menu button replaces
  // the hidden native menu bar.
  document.body.classList.toggle('titlebar-overlay', native && !!titleBarInfo.overlay);
  bridge.onFullScreen?.(active => document.body.classList.toggle('is-fullscreen', !!active));
  // The session restored by the main process: its folder, the saved documents
  // it reopened and the document that was active. A restored document means the
  // welcome page stays away, exactly like opening a file on the command line.
  if (initial.session?.path) {
    folder = { path: initial.session.path, name: initial.session.name, entries: initial.session.entries || [] };
  }
  for (const doc of initial.documents) await addDocument(doc);
  if ([...documents.values()].some(d => d.pinned)) orderTabs([...documents.values()]);
  const sessionActive = initial.session?.activePath
    ? [...documents.values()].find(doc => doc.path === initial.session.activePath)
    : null;
  if (sessionActive) activate(sessionActive.id);
  if (!documents.size) { const doc = await api('newDocument', welcome, '欢迎使用.md'); welcomeId = doc.id; await addDocument(doc); }
  drawSidebar();
  recentFiles = await api('recentFiles').catch(() => []);
  // Another program creating / renaming / deleting a file refreshes the tree.
  bridge.onFolderChanged?.(info => {
    if (!info || !folder || info.path !== folder.path) return;
    folder = info;
    refreshSearch();
    if (sideMode === 'files') drawSidebar();
  });
  bootstrapping = false;
  if (native && cleanWelcome(current()) && !folder && !$('#dialog').open && !initial.secondary) {
    const data = await api('deskOverview').catch(() => null);
    if (data && (data.drafts.length || data.files.length) && cleanWelcome(current()) && !$('#dialog').open) await openDesk('desk', data);
  }
  const startupNotice = initial.recoveryCount ? `已恢复 ${initial.recoveryCount} 篇未保存文档，请检查并另存为。`
    : folder ? `已恢复上次的文件夹“${folder.name}”。` : '';
  if (!notifySourceFallback(current(), startupNotice) && startupNotice) notify(startupNotice);
} catch (error) { notify(`启动失败：${error.message}`, true); }
