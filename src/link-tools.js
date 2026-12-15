import { markdownLanguage } from '@codemirror/lang-markdown';
import { isolateHistory } from '@codemirror/commands';
import { frontMatterBounds } from '../electron/front-matter.mjs';
import { escapeHTML, headings } from './markdown.js';
import { splitLinkTarget, headingForAnchor } from './links.js';

// Plain text only. Hovering must never render the target document's HTML,
// fetch its remote pictures or follow its links.
export function installLinkPreview({ current, api }) {
  let timer, anchor, popup;
  function clear() {
    clearTimeout(timer);
    popup?.remove();
    popup = anchor = null;
  }
  function schedule(event) {
    const link = event.target.closest?.('.md-widget a[href]');
    if (link && link === anchor) return;
    clear();
    if (!link || link.closest('.footnote-ref, .toc') || !link.closest('.md-widget')._inkstone) return;
    const doc = current(), href = link.getAttribute('href'), target = splitLinkTarget(href);
    const self = target.kind === 'anchor' && !!target.anchor;
    if (!doc || (!self && (target.kind !== 'local' || !markdownPath.test(target.path)))) return;
    anchor = link;
    timer = setTimeout(async () => {
      const data = self ? { name: doc.name, excerpt: doc.editor.view.state.doc.toString() }
        : await api('previewLink', doc.id, href).catch(() => null);
      if (!data || link !== anchor || !link.isConnected || current() !== doc || popup) return;
      const { excerpt, name } = data;
      const line = target.anchor && headingForAnchor(headings(excerpt), target.anchor)?.line;
      if (self && !line) return;
      const start = line ? line - 1 : 0;
      const preview = excerpt.split('\n').slice(start, start + 12).join('\n').trim().slice(0, 360);
      popup = document.createElement('aside');
      popup.className = 'link-excerpt';
      popup.setAttribute('role', 'tooltip');
      const title = document.createElement('strong');
      title.textContent = name;
      popup.append(title, document.createTextNode(preview || '空白文稿'));
      document.body.append(popup);
      const position = link.getBoundingClientRect();
      const x = Math.max(10, Math.min(position.left, window.innerWidth - popup.offsetWidth - 10));
      const y = position.bottom + popup.offsetHeight + 14 < window.innerHeight
        ? position.bottom + 6 : Math.max(10, position.top - popup.offsetHeight - 6);
      popup.style.left = x + 'px';
      popup.style.top = y + 'px';
    }, 450);
  }
  document.addEventListener('pointerover', schedule);
  document.addEventListener('focusin', schedule);
  for (const type of ['pointerout', 'focusout']) document.addEventListener(type, event => {
    if (anchor && !anchor.contains(event.relatedTarget)) clear();
  });
  for (const type of ['scroll', 'keydown', 'pointerdown']) document.addEventListener(type, clear, true);
  window.addEventListener('blur', clear);
}

const markdownPath = /\.(md|mdown|markdown|txt)$/i;
const slash = path => path.replaceAll('\\', '/');
const inFolder = (path, base) => path.startsWith(base + '/');

function relativeDestination(from, to) {
  const parent = from.split('/').slice(0, -1), parts = to.split('/');
  if (parent[0] !== parts[0]) return null;
  let prefix = 1;
  while (prefix < parent.length && parent[prefix] === parts[prefix]) prefix++;
  const leaf = parts.slice(prefix).map(part => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
  return '../'.repeat(parent.length - prefix) + leaf;
}

// The URL node gives exact source coordinates. Only direct, unambiguous,
// relative Markdown links are rewritten. A shared reference definition might
// be used by an image, so leave it, HTML, code and absolute URLs untouched.
export function linkRepairChanges(source, file, before, after, isDirectory = false) {
  if (!file || !before || !after || before === after) return [];
  const path = slash(file), oldPath = slash(before), next = slash(after);
  if ([path, oldPath, next].some(value => !/^(?:[A-Za-z]:)?\/(?!\/)/.test(value) || /[%\x00-\x1f]/.test(value))) return [];
  if (path === next || (isDirectory && inFolder(path, next))) return [];
  const bounds = frontMatterBounds(source);
  const changes = [];
  markdownLanguage.parser.parse(source).iterate({
    enter({ name, node, from, to }) {
      if (name !== 'URL' || node.parent?.name !== 'Link') return;
      if (bounds && from < bounds.closeStart) return;
      for (let parent = node.parent.parent; parent; parent = parent.parent) {
        if (parent.name === 'Image' || parent.name === 'Link') return;
      }
      if (source[from] === '<' && source[to - 1] === '>') { from++; to--; }
      const raw = source.slice(from, to).split('#', 1)[0];
      if (!raw || /[\\?&]|%(?:25|2f|5c)/i.test(raw)) return;
      let destination;
      try { destination = decodeURIComponent(raw); } catch { return; }
      if (!markdownPath.test(destination) || /^\/|[:\\?#\x00-\x1f]/.test(destination)) return;
      const parts = path.split('/').slice(0, -1);
      let descended = false;
      for (const part of destination.split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') {
          if (parts.length <= 1 || descended) return;
          parts.pop();
        } else { parts.push(part); descended = true; }
      }
      const old = parts.join('/');
      if (isDirectory ? !inFolder(old, oldPath) : old !== oldPath) return;
      const expected = next + old.slice(oldPath.length);
      const insert = relativeDestination(path, expected);
      if (insert && insert !== raw) changes.push({ from, to: from + raw.length, insert, expected });
    }
  });
  return changes;
}

export async function offerLinkRepair({ before, after, isDirectory, documents, showDialog, notify, flush, api }) {
  if (!before || !after || before === after) return;
  const plans = [], verified = new Map();
  for (const doc of documents.values()) {
    if (!doc.path || !doc.editor || doc.editor.view.state.doc.length > 1000000) continue;
    const source = doc.editor.view.state.doc.toString();
    const changes = [];
    for (const edit of linkRepairChanges(source, doc.path, before, after, isDirectory)) {
      const key = doc.id + '\n' + edit.insert;
      if (!verified.has(key)) {
        const target = await api('resolveLink', doc.id, decodeURIComponent(edit.insert)).catch(() => null);
        verified.set(key, target?.markdown && slash(target.path) === edit.expected);
      }
      if (verified.get(key)) changes.push({ from: edit.from, to: edit.to, insert: edit.insert });
    }
    if (changes.length) plans.push({ doc, source, path: doc.path, changes });
  }
  if (!plans.length) return;
  showDialog('更新文稿中的链接', `<div id="link-repair">
    <p class="dialog-description">选择要更新的已打开文稿。只修改编辑器中的相对链接，可以撤销。未打开的文件不会改动。</p>
    ${plans.map(({ doc, changes, source }, index) => {
      const first = changes[0];
      const example = source.slice(first.from, first.to) + ' → ' + decodeURIComponent(first.insert);
      return `<label><input type="checkbox" value="${index}"><span>${escapeHTML(doc.name)} · ${changes.length} 处<small>${escapeHTML(example)}</small></span></label>`;
    }).join('')}
    <div class="dialog-actions"><button data-dismiss>跳过</button><button class="primary" data-repair disabled>更新所选链接</button></div>
  </div>`);
  const dialog = document.querySelector('#app > dialog#dialog'), panel = dialog.querySelector('#link-repair');
  const submit = panel.querySelector('[data-repair]');
  panel.onchange = () => { submit.disabled = !panel.querySelector('input:checked'); };
  submit.onclick = async () => {
    const selected = [...panel.querySelectorAll('input:checked')].map(input => plans[Number(input.value)]);
    if (selected.some(({ doc, path, source }) => documents.get(doc.id) !== doc || doc.path !== path ||
        doc.editor.view.state.doc.toString() !== source)) {
      dialog.close();
      notify('文稿已变化，未修改链接。', true);
      return;
    }
    dialog.close();
    try {
      await Promise.all(selected.map(({ doc, changes }) => {
        doc.editor.view.dispatch({ changes, annotations: isolateHistory.of('full') });
        // Flush the recovery copy immediately, cancelling the ordinary delayed
        // autosave timer for this specific edit. The original file is untouched.
        return flush(doc);
      }));
      notify(`已更新 ${selected.length} 篇文稿中的链接，可撤销。请检查后保存。`);
    } catch (error) { notify(error.message, true); }
  };
}
