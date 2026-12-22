import { EditorState, Transaction } from '@codemirror/state';
import { runScopeHandlers } from '@codemirror/view';
import { search, getSearchQuery, setSearchQuery, findNext, findPrevious,
  replaceNext, replaceAll, selectMatches, closeSearchPanel } from '@codemirror/search';

import { DocumentSearchQuery } from './document-query.js';
export { DocumentSearchQuery };

// CodeMirror uses nextMatch both to navigate and to decide which match to
// replace. With an empty selection navigation already skipped the current
// insertion point, so the command only selects the next hit. Include the
// insertion in that same transaction, mapping its selection and scroll effect.
function replaceAtEmptyHit(tr) {
  if (tr.annotation(Transaction.userEvent) !== 'input.replace' || tr.docChanged) return tr;
  const state = tr.startState;
  const selection = state.selection.main;
  const spec = getSearchQuery(state);
  if (state.readOnly || !selection.empty || !(spec instanceof DocumentSearchQuery) || !spec.regexp) return tr;
  const pos = selection.from;
  const hit = spec.getCursor(state, pos).next().value;
  if (!hit || hit.from !== pos || hit.to !== pos) return tr;
  const insert = spec.create().getReplacement(hit);
  if (!insert) return tr;
  return [tr, { changes: { from: pos, insert }, sequential: true }];
}

// CodeMirror pre-fills the panel by dispatching a new base SearchQuery when
// it opens with a selection. Normalize that effect in the same transaction,
// before either the highlighter or a replacement command can use it.
export const documentSearch = [
  search({ top: true, createPanel: documentFindPanel }),
  EditorState.transactionFilter.of(replaceAtEmptyHit),
  EditorState.transactionExtender.of(transaction => {
    const effect = transaction.effects.findLast(item => item.is(setSearchQuery));
    if (!effect?.value.regexp || effect.value instanceof DocumentSearchQuery) return null;
    return { effects: setSearchQuery.of(new DocumentSearchQuery(effect.value)) };
  })
];

export function documentFindPanel(view) {
  const dom = document.createElement('div');
  dom.className = 'cm-search';
  dom.innerHTML = `
    <div class="find-row">
      <input name="search" main-field="true" class="cm-textfield" aria-label="查找" placeholder="查找" autocomplete="off">
      <span class="find-status" role="status" aria-atomic="true"></span>
      <button type="button" name="prev">上一个</button><button type="button" name="next">下一个</button>
      <button type="button" name="select">全选匹配</button>
    </div>
    <div class="find-row find-options">
      <label><input type="checkbox" name="case">区分大小写</label>
      <label><input type="checkbox" name="re">正则表达式</label>
      <label><input type="checkbox" name="word">全词匹配</label>
    </div>
    <div class="find-row find-replace"><input name="replace" class="cm-textfield" aria-label="替换" placeholder="替换" autocomplete="off">
      <button type="button" name="replace">替换</button><button type="button" name="replaceAll">全部替换</button></div>
    <button type="button" name="close" aria-label="关闭" title="关闭">×</button>`;
  const search = dom.querySelector('[name=search]');
  const replace = dom.querySelector('input[name=replace]');
  const matchCase = dom.querySelector('[name=case]');
  const regexp = dom.querySelector('[name=re]');
  const word = dom.querySelector('[name=word]');
  const status = dom.querySelector('.find-status');
  dom.querySelector('.find-replace').hidden = view.state.readOnly;
  const actions = { prev: findPrevious, next: findNext, select: selectMatches, replace: replaceNext, replaceAll, close: closeSearchPanel };
  dom.addEventListener('click', event => {
    if (event.target.matches('button')) actions[event.target.name](view);
  });
  dom.addEventListener('input', () => {
    const query = new DocumentSearchQuery({ search: search.value, replace: replace.value, caseSensitive: matchCase.checked,
      regexp: regexp.checked, wholeWord: word.checked });
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) });
  });
  dom.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (runScopeHandlers(view, event, 'search-panel')) event.preventDefault();
    else if (event.key === 'Enter' && (event.target === search || event.target === replace)) {
      event.preventDefault();
      if (event.target === replace) replaceNext(view);
      else (event.shiftKey ? findPrevious : findNext)(view);
    }
  });

  let worker, timer, sequence = 0, lastDoc, indexedQuery, currentFields, buildingId = 0;
  function closeWorker() {
    worker?.terminate();
    worker = null;
    buildingId = 0;
    lastDoc = indexedQuery = null;
  }
  function countUnavailable() {
    closeWorker();
    status.textContent = '暂无法统计，仍可查找';
  }
  function refreshCount() {
    const query = getSearchQuery(view.state);
    const id = ++sequence;
    clearTimeout(timer);
    if (!query.valid) {
      if (buildingId) closeWorker();
      status.textContent = query.search ? '正则表达式无效' : '';
      return;
    }
    // Replacement text does not affect match positions.
    const options = { search: query.search, caseSensitive: query.caseSensitive, regexp: query.regexp,
      wholeWord: query.wholeWord, literal: query.literal };
    const wordChars = query.wholeWord ? view.state.languageDataAt('wordChars', view.state.selection.main.head) : [];
    const key = JSON.stringify([options, wordChars]);
    const changed = lastDoc !== view.state.doc || indexedQuery !== key;
    if (changed && buildingId) closeWorker();
    if (changed) status.textContent = '正在查找…';
    timer = setTimeout(() => {
      if (!worker) {
        try {
          worker = new Worker(new URL('./document-find.worker.js', import.meta.url), { type: 'module' });
        } catch {
          countUnavailable();
          return;
        }
        worker.onerror = worker.onmessageerror = countUnavailable;
        worker.onmessage = ({ data }) => {
          if (buildingId === data.id) buildingId = 0;
          if (data.id !== sequence) return;
          const message = data.selected ? `第 ${data.selected} / ${data.total} 处`
            : data.total ? `共 ${data.total} 处匹配` : '无匹配';
          if (status.textContent !== message) status.textContent = message;
        };
      }
      const { from, to } = view.state.selection.main;
      const message = { id, selection: { from, to } };
      if (changed) {
        buildingId = id;
        message.query = options;
        message.wordChars = wordChars;
        if (lastDoc !== view.state.doc) message.doc = view.state.doc.toString();
        lastDoc = view.state.doc;
        indexedQuery = key;
      }
      worker.postMessage(message);
    }, changed ? 80 : 0);
  }
  function syncFields() {
    const query = getSearchQuery(view.state);
    if (currentFields === query) return;
    currentFields = query;
    if (search.value !== query.search) search.value = query.search;
    if (replace.value !== query.replace) replace.value = query.replace;
    matchCase.checked = query.caseSensitive;
    regexp.checked = query.regexp;
    word.checked = query.wholeWord;
    search.setAttribute('aria-invalid', String(Boolean(query.search && !query.valid)));
  }
  return {
    dom, top: true,
    mount() { syncFields(); search.focus(); search.select(); refreshCount(); },
    update(update) {
      if (currentFields !== getSearchQuery(view.state) || update.docChanged || update.selectionSet) {
        syncFields();
        refreshCount();
      }
    },
    destroy() { clearTimeout(timer); closeWorker(); }
  };
}
