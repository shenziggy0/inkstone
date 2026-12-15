import { escapeHTML as esc, statistics } from './markdown.js';
import { icon } from './icons.js';
import './desk.css';

const numbers = new Intl.NumberFormat('zh-CN');
const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateKey = date => [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n => String(n).padStart(2,'0')).join('-');

// Keep counts local and aggregate changes instead of sending keystrokes over IPC.
export function trackWriting(doc, update) {
  if (!update.transactions.some(t => t.isUserEvent('input') || t.isUserEvent('delete'))) return;
  update.changes.iterChanges((from, to, _a, _b, inserted) => {
    const previous = update.startState.sliceDoc(from, to);
    const size = text => { let count = 0; for (const ch of text) if (!/\s/u.test(ch)) count++; return count; };
    doc.added = (doc.added || 0) + Math.max(0, size(inserted.toString()) - size(previous));
  });
}

export async function rememberView(doc, api) {
  if (!doc?.editor) return;
  clearTimeout(doc.viewTimer);
  const { view } = doc.editor;
  const cursor = view.state.selection.main.head;
  const line = view.state.doc.lineAt(cursor).number;
  if (view.dom.isConnected && !doc.restoringScroll) doc.lastScroll = Math.round(view.scrollDOM.scrollTop);
  const scroll = doc.lastScroll ?? doc.desk?.scroll ?? 0;
  const added = doc.added || 0;
  doc.added = 0;
  try { await api('deskTrack', doc.id, { cursor, line, scroll }, added); }
  catch (error) { doc.added += added; throw error; }
}

export function restoreView(doc) {
  const { view } = doc.editor;
  if (!doc.viewRestored) {
    doc.viewRestored = true;
    doc.lastScroll = doc.desk?.scroll || 0;
    const cursor = Math.min(doc.desk?.cursor || 0, view.state.doc.length);
    if (cursor) view.dispatch({ selection: { anchor: cursor } });
  }
  if (!doc.lastScroll) return;
  const selection = view.state.selection;
  const scroll = doc.lastScroll;
  // During multi-tab startup a mount may be detached before its first
  // measurement. Retry on the next activation without replacing the caret.
  doc.restoringScroll = true;
  view.requestMeasure({
    read: () => view.state.selection === selection,
    write: unchanged => {
      if (!view.dom.isConnected) return;
      if (unchanged) view.scrollDOM.scrollTop = scroll;
      doc.restoringScroll = false;
    }
  });
}

function collectRows(data, open, displayName) {
  const known = new Map(data.files.map(item => [item.path, item]));
  const entries = open.map(doc => ({
    ...known.get(doc.path), name: displayName(doc), id: doc.id, path: doc.path,
    active: true, draft: !doc.path, favorite: doc.favorite, pinned: doc.pinned,
    notes: doc.notes?.filter(n => !n.done) || known.get(doc.path)?.notes || []
  }));
  const paths = new Set(open.map(doc => doc.path));
  return [...entries, ...data.drafts.map(item => ({...item, draft: true})),
    ...data.files.filter(item => !paths.has(item.path))].sort((a,b) =>
    Number(!!b.pinned) - Number(!!a.pinned) || Number(!!b.active) - Number(!!a.active) || (b.updated||0) - (a.updated||0));
}

export function showDesk({ data, open, showDialog, displayName, resume, notify }, mode = 'recent') {
  const entries = collectRows(data, open, displayName);
  const sections = [
    ['recent', '继续写作', entries],
    ['favorite','收藏', entries.filter(e => e.favorite)],
    ['draft','草稿箱', entries.filter(e => e.draft)],
    ['note','续写提示', entries.flatMap(e => e.notes.map(note => ({...e, note})))]
  ];
  const initial = Math.max(0, sections.findIndex(s => s[0] === mode));
  showDialog('写作台', `<div class="writing-desk">
    <div role="tablist" aria-label="文稿分类" class="desk-switch">
      ${sections.map(([key, name]) => `<button type="button" role="tab" aria-controls="desk-list" id="desk-${key}">${name}</button>`).join('')}
    </div>
    <div id="desk-list" role="tabpanel"></div>
    <div class="dialog-actions"><button data-menu-command="open">${icon('open')}打开文稿</button><button class="primary" data-menu-command="new">${icon('plus')}新建文稿</button></div>
  </div>`);
  const panel = document.querySelector('#app > dialog#dialog .writing-desk');
  const list = panel.querySelector('#desk-list');
  const tabs = [...panel.querySelectorAll('[role=tab]')];
  const empty = ['打开或新建文稿后，可以从这里继续写。','在文稿标题旁点击星标，收藏常用文件。','退出时可自动保留未命名草稿。也可以在文稿菜单中选择「放入草稿箱」。','选中一段文字，点击「留个续写提示」，下次可以直接回到原处。'];
  function select(i) {
    const rows = sections[i][2];
    tabs.forEach((button,j) => {
      button.setAttribute('aria-selected', String(i === j));
      button.tabIndex = i === j ? 0 : -1;
    });
    panel.style.setProperty('--desk-tab', i);
    list.setAttribute('aria-labelledby', tabs[i].id);
    list.innerHTML = (data.unreadable && i === 2 ? '<p role="alert">有草稿暂时无法读取，原文件仍然保留。</p>' : '') +
      (rows.map((row,j) => {
        const meta = [row.active ? '已打开' : row.draft ? '本地草稿' : '', !row.active && row.updated ? dateFormat.format(row.updated) : '',
          row.line ? `第 ${row.line} 行` : '', row.notes.length ? `${row.notes.length} 条提示` : ''].filter(Boolean).join(' · ');
        return `<button class="desk-row" data-row="${j}" title="${esc(row.path || row.name)}">
          ${icon(row.note ? 'compose' : row.pinned ? 'pin' : row.draft ? 'filePlus' : 'file')}
          <span><strong>${esc(row.note?.text || row.name)}</strong><small>${esc(row.note ? row.name : meta)}</small></span>
          ${icon(row.favorite ? 'star' : 'chevron')}</button>`;
      }).join('') || `<div class="empty-state">${empty[i]}</div>`);
    list.scrollTop = 0;
    list.onclick = async event => {
      const button = event.target.closest('[data-row]');
      if (!button || panel.inert) return;
      panel.inert = true;
      try {
        const row = rows[Number(button.dataset.row)];
        panel.closest('dialog').close();
        await resume(row);
      } catch (error) { notify(error.message, true); }
      finally { panel.inert = false; }
    };
  }
  tabs.forEach((tab,i) => {
    tab.onclick = () => select(i);
    tab.onkeydown = event => {
      const index = { ArrowLeft: (i+3)%4, ArrowRight: (i+1)%4, Home: 0, End: 3 }[event.key];
      if (index === undefined) return;
      event.preventDefault(); select(index); tabs[index].focus();
    };
  });
  select(initial);
  tabs[initial].focus();
}

export function showProgress({ days, goal, doc, showDialog, setPreferences, notify }) {
  const stats = doc.statistics || statistics(doc.content);
  const date = new Date();
  const today = days[dateKey(date)] || 0;
  date.setDate(date.getDate() - 83);
  const cells = Array.from({length:84}, () => {
    const key = dateKey(date);
    const count = days[key] || 0;
    date.setDate(date.getDate()+1);
    return { key, count };
  });
  const sum = n => numbers.format(cells.slice(-n).reduce((total, d) => total+d.count,0));
  showDialog('写作统计', `<form id="writing-progress">
    <div class="progress-title"><strong>今天新增 ${numbers.format(today)} 字</strong>
      <label>每日目标 <input type="number" name="goal" value="${goal}" min="1" max="999999" required> 字</label></div>
    <progress max="${goal}" value="${Math.min(today, goal)}" aria-label="今日写作目标"></progress>
    <p>近 7 天新增 ${sum(7)} 字 · 近 30 天新增 ${sum(30)} 字</p>
    <div class="calendar-dates"><span>${cells[0].key}</span><span>今天</span></div>
    <div class="writing-calendar" role="img" aria-label="最近十二周的写作记录">
      ${cells.map(({key,count}) => `<span title="${key} · ${count} 字" style="--ink:${Math.min(100,Math.ceil(count/goal*4)*25)}%"></span>`).join('')}
    </div>
    <p class="calendar-caption">过去 12 周，颜色越深代表越接近目标。按输入和粘贴时新增的非空白字符统计。</p>
    <p>当前文稿共 ${numbers.format(stats.words)} 字词，预计阅读 ${stats.minutes} 分钟。</p>
    <div class="dialog-actions"><button class="primary" type="submit">保存目标</button></div>
  </form>`);
  const form = document.querySelector('#app > dialog#dialog #writing-progress');
  form.onsubmit = async event => {
    event.preventDefault();
    try { await setPreferences({dailyGoal: Number(form.elements.goal.value)}); form.closest('dialog').close(); }
    catch (error) { notify(error.message, true); }
  };
}
