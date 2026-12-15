import './assistant.css';
import { isolateHistory } from '@codemirror/commands';

const staleSelection = '文档或选区已变化，请重新选中文字并打开助手。';

// Keep Markdown indentation, trailing hard breaks and blank lines in the editor.
// A changed paragraph count cannot be paired reliably by position.
export function compareParagraphs(text, answer, offset = 0) {
  const original = text.trim();
  const start = offset + text.length - text.trimStart().length;
  const suggested = answer.trim();
  const split = /\n(?:[ \t]*\n)+/;
  const parts = original.split(/(\n(?:[ \t]*\n)+)/);
  const replacements = suggested.split(split);
  const grouped = parts.length !== replacements.length * 2 - 1;
  const changes = [];
  if (grouped) {
    changes.push({ from: start, to: start + original.length, before: original, insert: suggested });
  } else {
    let from = start;
    for (let i = 0; i < parts.length; i += 2) {
      const part = parts[i];
      const before = part.trim();
      const insert = replacements[i / 2].trim();
      const at = from + part.length - part.trimStart().length;
      if (before !== insert) changes.push({ from: at, to: at + before.length, before, insert, number: i / 2 + 1 });
      from += part.length + (parts[i + 1]?.length || 0);
    }
  }
  return { changes, grouped };
}

export async function openAssistant({ api, current, showDialog, notify, captureSelection, flush }, settingsOnly = false) {
  const selection = !settingsOnly && captureSelection();
  const text = selection ? selection.source.slice(selection.from, selection.to) : '';
  const snapshot = selection ? selection.doc.editor.view.state.doc : null;
  showDialog('AI 写作助手', '<section id="assistant"><p role="status">正在读取设置…</p></section>');
  const dialog = document.querySelector('#app > dialog#dialog');
  const root = dialog?.querySelector('#dialog-content > #assistant');
  if (!dialog?.open || !root) return;
  const find = selector => root.querySelector(selector);
  const live = () => dialog.open && root.isConnected;
  let requestId, settings;

  function cancel() {
    if (requestId) api('cancelAssistant', requestId).catch(() => {});
    requestId = null;
  }
  // Another sheet may take over the shared dialog without a close event.
  const observer = new MutationObserver(() => {
    if (live()) return;
    observer.disconnect();
    cancel();
    root.replaceChildren();
  });
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  observer.observe(root.parentElement, { childList: true });

  function draw(title, body) {
    dialog.querySelector('#dialog-title').textContent = title;
    root.innerHTML = body;
    dialog.scrollTop = 0;
  }
  function message(text, error = false) {
    const status = find('[role=status]');
    status.classList.toggle('assistant-error', error);
    status.textContent = text;
  }
  function unchanged() {
    if (!selection || current() !== selection.doc) return false;
    const { state } = selection.doc.editor.view;
    return state.doc === snapshot && state.selection.main.from === selection.from && state.selection.main.to === selection.to;
  }

  function configure() {
    draw('AI 助手设置', `
      <label class="assistant-row">启用 AI 写作助手<input name="enabled" type="checkbox" role="switch"></label>
      <p>默认关闭。只有点击「发送选区」时，才会向下方服务提交选中文字和写作要求。远程服务可能保留内容并计费。</p>
      <label>服务类型<select name="mode"><option value="local">本地模型 · OpenAI 兼容</option><option value="openai">OpenAI 兼容服务</option></select></label>
      <label>服务地址<input name="endpoint" type="url" autocomplete="off" spellcheck="false" maxlength="2048"></label>
      <p id="assistant-url-note"></p>
      <label>模型名称<input name="model" autocomplete="off" spellcheck="false" maxlength="200" placeholder="填写服务中的模型 ID"></label>
      <label>API 密钥（可选）<input name="token" type="password" autocomplete="new-password" maxlength="4096" spellcheck="false"></label>
      <label class="assistant-clear"><input type="checkbox" name="clearToken">清除已保存的密钥</label>
      <p>密钥由系统密钥库加密。切换服务类型或地址后，旧密钥会被清除。</p>
      <p role="status"></p>
      <div class="dialog-actions"><button data-dismiss>取消</button><button id="assistant-save" class="primary">保存设置</button></div>`);
    const enabled = find('[name=enabled]');
    const mode = find('[name=mode]');
    const endpoint = find('[name=endpoint]');
    const model = find('[name=model]');
    const token = find('[name=token]');
    const clear = find('[name=clearToken]');
    const save = find('#assistant-save');
    enabled.checked = settings.enabled;
    mode.value = settings.mode;
    endpoint.value = settings.endpoint;
    model.value = settings.model;
    clear.parentElement.hidden = !settings.hasToken;
    clear.onchange = () => { token.value = ''; token.disabled = clear.checked; };
    const updateHint = () => {
      token.placeholder = settings.hasToken && mode.value === settings.mode && endpoint.value === settings.endpoint
        ? '已保存，留空沿用' : '服务无需密钥时留空';
      find('#assistant-url-note').textContent = mode.value === 'local'
        ? '请先启动本机服务。例如 http://127.0.0.1:11434/v1'
        : '填写 HTTPS 地址，例如 https://api.openai.com/v1';
    };
    updateHint();
    mode.onchange = () => {
      endpoint.value = mode.value === settings.mode ? settings.endpoint
        : mode.value === 'local' ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1';
      token.value = '';
      updateHint();
    };
    endpoint.oninput = () => { token.value = ''; updateHint(); };
    save.onclick = async event => {
      if (!event.isTrusted || !live() || save.disabled) return;
      save.disabled = true;
      const input = { revision: settings.revision, enabled: enabled.checked, mode: mode.value,
        endpoint: endpoint.value, model: model.value, clearToken: clear.checked, token: token.value };
      token.value = '';
      try {
        settings = await api('saveAssistantSettings', input);
        if (!live()) return;
        if (!settingsOnly && settings.enabled) compose();
        else { dialog.close(); notify('AI 助手设置已保存'); }
      } catch (error) {
        if (live()) { message(error.message, true); save.disabled = false; }
      }
    };
    enabled.focus();
  }

  function compose() {
    if (!text.trim() || text.length > 12000 || !unchanged()) {
      dialog.close();
      notify(!text.trim() ? '请先选中要处理的文字。' : text.length > 12000 ? '请将选区缩小到 12000 个字符以内。' : staleSelection, true);
      return;
    }
    draw('AI 写作助手', `
      <div class="assistant-row"><strong id="assistant-model"></strong><button id="assistant-edit">更改设置</button></div>
      <p id="assistant-destination"></p>
      <label>写作操作<select name="task">
        <option value="polish">润色</option><option value="shorten">精简</option><option value="expand">扩写</option>
        <option value="translate">翻译</option><option value="correct">纠错</option><option value="custom">自定义要求</option>
      </select></label>
      <label hidden><span id="assistant-prompt-label"></span><textarea name="prompt" rows="2" maxlength="1000"></textarea></label>
      <div>选中文字 · ${text.length} 个字符</div><div class="assistant-text" tabindex="0"></div>
      <p>仅发送上方选区和写作要求。服务可能计费，取消或重试前请注意用量。</p>
      <p role="status"></p>
      <div class="dialog-actions"><button id="assistant-cancel" hidden>取消请求</button><button id="assistant-send" class="primary">发送选区</button></div>`);
    find('#assistant-model').textContent = settings.model;
    find('#assistant-destination').textContent = '发送至 ' + settings.endpoint + '/chat/completions';
    find('.assistant-text').textContent = text;
    const edit = find('#assistant-edit');
    edit.onclick = configure;
    const task = find('[name=task]');
    const prompt = find('[name=prompt]');
    const send = find('#assistant-send');
    const stop = find('#assistant-cancel');
    task.onchange = () => {
      const translation = task.value === 'translate';
      prompt.parentElement.hidden = !translation && task.value !== 'custom';
      find('#assistant-prompt-label').textContent = translation ? '目标语言' : '写作要求';
      prompt.value = translation ? '英语' : '';
      message('');
    };
    function busy(value) {
      edit.disabled = task.disabled = prompt.disabled = value;
      send.hidden = value;
      stop.hidden = !value;
      send.textContent = '重试发送';
      if (value) stop.focus();
    }
    stop.onclick = () => {
      cancel();
      busy(false);
      message('已取消。已发出的内容无法撤回。');
    };
    send.onclick = async event => {
      if (!event.isTrusted || requestId || !live()) return;
      if (!unchanged()) return message(staleSelection, true);
      if (!prompt.parentElement.hidden && !prompt.value.trim()) return message('请填写目标语言或写作要求。', true);
      const id = requestId = crypto.randomUUID();
      busy(true);
      message('正在处理选区…');
      try {
        await flush(selection.doc);
        if (!live() || requestId !== id) return;
        if (!unchanged()) throw new Error(staleSelection);
        const answer = await api('requestAssistant', {
          id: selection.doc.id, from: selection.from, to: selection.to, text, task: task.value,
          prompt: prompt.value, requestId: id, revision: settings.revision
        });
        if (!live() || requestId !== id) return;
        if (!unchanged()) throw new Error(staleSelection);
        const { changes, grouped } = compareParagraphs(text, answer, selection.from);
        if (!changes.length) message('模型未提出修改。可以更换写作操作。');
        else review(changes, grouped);
      } catch (error) {
        if (live() && requestId === id) message(error.message, true);
      } finally {
        if (requestId === id) { requestId = null; busy(false); }
      }
    };
    task.focus();
  }

  function review(changes, grouped) {
    draw('对比修改', `
      <p>${grouped ? '模型改变了段落数量，请整体对比选区。' : '只显示有改动的段落。未接受的段落会保留原文。'}</p>
      <div class="assistant-changes"></div>
      <p role="status"></p>
      <div class="dialog-actions"><button data-dismiss>放弃修改</button><button id="assistant-all">全部接受</button><button class="primary" id="assistant-apply" disabled>应用修改</button></div>`);
    const list = find('.assistant-changes');
    const apply = find('#assistant-apply');
    const accepted = new Set();
    const updateCount = () => {
      apply.disabled = !accepted.size;
      apply.textContent = `应用修改（${accepted.size}）`;
    };
    const choices = changes.map(change => {
      const row = document.createElement('section');
      row.className = 'assistant-change';
      row.innerHTML = `<div class="assistant-row"><strong>${grouped ? '整个选区' : '第 ' + change.number + ' 段'}</strong>
        <div><button data-reject aria-pressed="false">拒绝</button><button data-accept aria-pressed="false">接受</button></div></div>
        <div class="assistant-pair"><div>原文<div class="assistant-text"></div></div><div>建议<div class="assistant-text"></div></div></div>`;
      const [before, after] = row.querySelectorAll('.assistant-text');
      before.textContent = change.before;
      after.textContent = change.insert;
      const accept = row.querySelector('[data-accept]');
      const reject = row.querySelector('[data-reject]');
      const choose = yes => {
        if (yes) accepted.add(change);
        else accepted.delete(change);
        accept.setAttribute('aria-pressed', String(yes));
        reject.setAttribute('aria-pressed', String(!yes));
        updateCount();
      };
      accept.onclick = () => choose(true);
      reject.onclick = () => choose(false);
      list.append(row);
      return choose;
    });
    find('#assistant-all').onclick = () => choices.forEach(choose => choose(true));
    apply.onclick = () => {
      if (!live() || !accepted.size) return;
      if (!unchanged()) return message(staleSelection, true);
      // A single undo restores every accepted paragraph and leaves rejected anchors intact.
      const edits = changes.filter(change => accepted.has(change)).map(({ from, to, insert }) => ({ from, to, insert }));
      const { view } = selection.doc.editor;
      view.dispatch({ changes: edits, annotations: isolateHistory.of('full'), userEvent: 'input.assistant' });
      dialog.close();
      view.focus();
      notify(`已应用 ${edits.length} 处修改，可撤销。`);
    };
    list.querySelector('button').focus();
  }

  try {
    settings = await api('assistantSettings');
    if (!live()) return;
    if (settingsOnly || !settings.enabled) configure();
    else compose();
  } catch (error) {
    if (live()) message(error.message, true);
  }
}
