import { escapeHTML as esc, headings, statistics } from './markdown.js';
import { icon } from './icons.js';
import { toggleSection, folds } from './sections.js';

export function installInspector({ current, notify, native, openDocuments, api, flush, documents, focus, displayName, notesHTML }) {
  const panel = document.querySelector('#app > .workspace > #inspector');
  const body = panel.querySelector('.inspector-body');
  const toggle = document.querySelector('.topbar [data-command=inspect]');
  let key, results, lastContent, request = 0;
  const list = (items, all) => items.map((item, i) => `<div class="section-entry">
    <button data-index="${i}" title="${esc(item.title)}" style="--depth:${item.level || 1}">${esc(item.title)}${all ? `<small>${esc(item.path.split(/[\\/]/).pop())} · 第 ${item.line} 行</small>` : ''}</button>
    ${all ? '' : `<button data-fold="${item.line}" aria-label="折叠或展开${esc(item.title)}" title="折叠或展开章节">${icon('chevron')}</button>`}
  </div>`).join('');
  function update() {
    if (panel.hidden || results || !current()) return;
    const doc = current();
    const items = headings(doc.content);
    const selection = doc.editor.view.state.selection.main;
    const line = doc.editor.view.state.doc.lineAt(selection.head).number;
    const active = items.findLastIndex(item => item.line <= line);
    const collapsed = doc.editor.view.state.field(folds).map(item => item.start);
    const next = JSON.stringify([doc.id,doc.path,items,doc.notes,collapsed,doc.content.length]);
    if (next !== key || lastContent !== doc.content) {
      lastContent = doc.content;
      key = next;
      const top = body.scrollTop;
      const stats = doc.statistics || statistics(doc.content);
      body.innerHTML = `<h3 title="${esc(doc.path || displayName(doc))}">${esc(displayName(doc))}</h3>
        <p>${stats.words.toLocaleString()} 字词 · ${stats.lines.toLocaleString()} 行 · 约 ${stats.minutes} 分钟</p>
        ${native ? '<button class="panel-link" data-command="resources">图片与引用</button>' : ''}
        <h3>本篇大纲</h3>${list(items,false) || '<p>输入 # 和空格建立标题。</p>'}
        ${native && doc.notes?.length ? `<section class="inspector-notes"><h3>续写提示</h3>${notesHTML(doc,false)}</section>` : ''}`;
      for (const button of body.querySelectorAll('[data-fold]')) button.setAttribute('aria-expanded',String(!collapsed.includes(Number(button.dataset.fold))));
      body.scrollTop = top;
    }
    body.querySelector('[aria-current]')?.removeAttribute('aria-current');
    body.querySelector(`[data-index="${active}"]`)?.setAttribute('aria-current','location');
  }
  function show(visible = panel.hidden) {
    panel.hidden = !visible;
    toggle?.setAttribute('aria-pressed', String(visible));
    request++; key = null; results = null;
    update();
    if (!visible) focus(current()?.id);
  }
  async function search() {
    show(true);
    if (!native) return;
    results = [];
    const seq = ++request;
    body.innerHTML = '<p role="status">正在查找文件夹中的标题…</p>';
    const doc = current();
    try {
      await Promise.all([...documents.values()].map(d => flush(d)));
      const data = await api('scanResources',doc.id,'folder');
      if (seq !== request) return;
      results = data.headings;
      body.innerHTML = `<button class="panel-link" data-back>返回本篇大纲</button>
        <input type="search" aria-label="搜索跨文稿标题" placeholder="搜索标题或文稿名">
        <p role="status"></p><div class="heading-results"></div>`;
      const input = body.querySelector('input');
      input.oninput = () => {
        const query = input.value.trim().toLowerCase();
        const matches = data.headings.filter(h => (h.title+' '+h.path.split(/[\\/]/).pop()).toLowerCase().includes(query));
        results = matches.slice(0,200);
        body.querySelector('[role=status]').textContent = `${matches.length} 个标题${matches.length>200?'，显示前 200 个':''}${data.truncated || data.skipped ? '，部分文件未扫描' : ''}`;
        body.querySelector('.heading-results').innerHTML = list(results,true);
      };
      input.oninput(); input.focus();
    } catch (error) {
      if (seq === request) body.innerHTML = `<button class="panel-link" data-back>返回本篇大纲</button><p>${esc(error.message)}</p>`;
    }
  }
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const doc = current();
    if (button.hasAttribute('data-back')) show(true);
    if (button.dataset.fold) {
      if (doc.content !== lastContent) { update(); return; }
      if (!toggleSection(doc.editor.view, Number(button.dataset.fold))) notify('仅支持排版视图中包含正文的独立章节。');
      update(); return;
    }
    if (button.dataset.index === undefined) return;
    try {
      const item = (results || headings(doc.content))[Number(button.dataset.index)];
      if (!item) return;
      if (results) await openDocuments(await api('openPath',item.path));
      current().editor.jump(item.line);
      if (innerWidth < 1080) show(false);
    } catch (error) { notify(error.message, true); }
  });
  return { show, search, update };
}
