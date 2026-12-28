import { assetURL, decodeAssetReference, escapeHTML } from './markdown.js';
import { webpQualityFor } from './image-quality.js';
import './resources.css';

const sizeLabel = bytes => bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
const note = value => `<p class="resource-note">${escapeHTML(value)}</p>`;
const sections = { images: '图片', broken: '失效引用', backlinks: '反向链接', tagged: '标签', unused: '未引用图片' };

export async function openResources({ current, api, showDialog, notify, flush, runCommand, folder, prefs, setPreferences }) {
  const doc = current();
  if (!doc) return;
  const options = { imageByDocument: '已保存文稿的新图片加上文档名前缀', pasteWebP: '粘贴或拖入静态 PNG、JPEG 时尝试压缩为 WebP' };
  showDialog('资源与引用', `<section id="resources">
    <nav aria-label="资源分类">${Object.entries(sections).map(([key, label]) => `<button data-section-key="${key}">${label}</button>`).join('')}</nav>
    <div class="resource-tools"><span></span><button data-refresh>刷新</button></div>
    <div class="resource-body" aria-live="polite"></div>
    <details><summary>图片插入设置</summary>${Object.entries(options).map(([key, label]) =>
      `<label><input type="checkbox" name="${key}" ${prefs[key] ? 'checked' : ''}>${label}</label>`).join('')}
      ${note('只影响后续插入。压缩结果更小时才采用，动画保留原图。独占一段且没有标题的本地图片可拖动右边缘调整宽度。')}
    </details></section>`);
  const dialog = document.querySelector('#app > dialog#dialog');
  const panel = dialog.querySelector('#resources');
  const body = panel.querySelector('.resource-body');
  const status = panel.querySelector('.resource-tools span');
  const refresh = panel.querySelector('[data-refresh]');
  let section = 'images', local, workspace, loading = false;
  const active = () => dialog.open && panel.isConnected && current() === doc;
  const previewURL = image => escapeHTML(assetURL(doc.id, image.src, local.imageRoot));

  function documents(items) {
    return items.map((item, index) => `<button class="resource-row" data-open-resource="${index}"><strong>${escapeHTML(item.relative)}</strong>
      <small>${item.line ? '第 ' + item.line + ' 行' : escapeHTML(item.tags.map(t => '#' + t).join('  '))}</small></button>`).join('');
  }
  function filterTags() {
    const query = body.querySelector('input').value.trim().replace(/^#/, '').toLowerCase();
    let count = 0;
    body.querySelectorAll('[data-open-resource]').forEach((button, index) => {
      button.hidden = !workspace.tagged[index].tags.some(tag => tag.toLowerCase().includes(query));
      if (!button.hidden) count++;
    });
    body.querySelector('[data-no-tag]').hidden = count > 0;
  }
  function draw() {
    if (!active()) return;
    body.scrollTop = 0;
    const folderSection = !['images', 'broken'].includes(section);
    const result = folderSection ? workspace : local;
    for (const button of panel.querySelectorAll('[data-section-key]')) {
      const key = button.dataset.sectionKey;
      const count = (local?.[key] ?? workspace?.[key])?.length;
      button.setAttribute('aria-pressed', String(section === key));
      button.textContent = sections[key] + (count ? ' ' + count : '');
    }
    status.textContent = folderSection ? folder?.path || '未打开工作目录' : doc.name;
    status.title = status.textContent;
    if (folderSection && !folder?.path) {
      body.innerHTML = note('打开本地文件夹后即可检查文档间的引用。') + '<button data-menu-command="folder">打开文件夹…</button>';
      return;
    }
    if (!result) { body.innerHTML = note('正在检查本地文件…'); return; }
    const warning = (result.truncated ? note('文件或结果较多，仅显示部分结果。') : '') +
      (result.skipped ? note(`有 ${result.skipped} 个文件或目录未检查。`) : '');
    const rows = result[section];
    switch (section) {
      case 'images':
        body.innerHTML = warning + (local.remote ? note(`已跳过 ${local.remote} 处远程或嵌入图片，不请求网络。`) : '') +
          (rows.length ? `<div class="resource-grid">${rows.map((item, index) => {
            const name = escapeHTML(decodeAssetReference(item.src));
            return `<button data-preview="${index}" title="${name}"><img loading="lazy" src="${previewURL(item)}" alt="">
              <strong>${name}</strong><small>${sizeLabel(item.bytes)} · 第 ${item.line} 行</small></button>`;
          }).join('')}</div>` : note('当前文稿没有可预览的本地图片。'));
        break;
      case 'broken':
        body.innerHTML = warning + (rows.map(item => `<button data-jump-resource="${item.line}" class="resource-row"><strong>${escapeHTML(item.src || '空路径')}</strong>
          <small>第 ${item.line} 行 · ${item.kind}</small></button>`).join('') || note('没有发现失效的本地图片或 Markdown 文件链接。'));
        break;
      case 'backlinks':
        body.innerHTML = warning + (doc.path ? documents(rows) || note('工作目录中未找到指向当前文稿的链接。') : note('请先保存当前文稿。'));
        break;
      case 'tagged':
        body.innerHTML = warning + '<input type="search" aria-label="查找标签" placeholder="查找 #标签 或文档属性中的 tags">' +
          documents(rows) + '<div data-no-tag>' + note('没有找到匹配的标签。') + '</div>';
        filterTags();
        break;
      case 'unused':
        body.innerHTML = warning + note(`已检查 ${workspace.scanned} 篇文稿及打开的草稿。仅列出当前文稿旁 assets 中未发现引用的图片。目录外和历史版本可能仍在使用。`) +
          note(workspace.reason ? workspace.reason + '，本次只能定位文件。' : '仅按应用规则命名的图片可移入' + workspace.trashName + '，操作前会再次检查。') +
          rows.map((item, index) => `<div class="resource-row"><strong>${escapeHTML(item.name)}</strong><small>${sizeLabel(item.bytes)}</small>
          <button data-reveal="${index}">定位</button>${item.canTrash ? `<button data-trash="${index}">移到${workspace.trashName}</button>` : ''}</div>`).join('');
        break;
    }
  }
  async function load(reset = false) {
    if (loading || !active()) return;
    if (reset) local = workspace = null;
    draw();
    const isLocal = section === 'images' || section === 'broken';
    if (isLocal ? local : workspace || !folder?.path) return;
    loading = true;
    refresh.disabled = true;
    try {
      await flush(doc);
      if (!active()) return;
      if (isLocal) local = await api('scanResources', doc.id, 'document');
      else workspace = await api('scanResources', doc.id, 'folder');
    } catch (error) {
      if (active()) body.innerHTML = note(error.message);
      return;
    } finally { loading = false; refresh.disabled = false; }
    if (isLocal !== (section === 'images' || section === 'broken')) return load();
    draw();
  }

  body.addEventListener('input', event => { if (event.target.type === 'search') filterTags(); });
  // A nonempty regular file can still contain invalid image bytes.
  body.addEventListener('error', event => {
    const button = event.target.closest('[data-preview]');
    if (!button || button.disabled) return;
    const item = local.images[button.dataset.preview];
    if (!item) return;
    button.disabled = true;
    button.querySelector('small').textContent = '图片无法解码';
    if (!local.broken.some(entry => entry.src === item.src)) {
      local.broken.push({ ...item, kind: '图片无法解码' });
      panel.querySelector('[data-section-key="broken"]').textContent = '失效引用 ' + local.broken.length;
    }
  }, true);
  panel.addEventListener('change', async event => {
    const field = event.target;
    if (!Object.hasOwn(options, field.name)) return;
    field.disabled = true;
    try { await setPreferences({ [field.name]: field.checked }); }
    catch (error) { field.checked = !field.checked; notify(error.message, true); }
    finally { field.disabled = false; }
  });
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || !active()) return;
    const data = button.dataset;
    try {
      if (data.sectionKey || 'refresh' in data) {
        if (data.sectionKey) section = data.sectionKey;
        if (loading) draw();
        else await load('refresh' in data);
      } else if ('preview' in data) {
        const item = local.images[data.preview];
        body.innerHTML = `<div class="resource-tools"><button data-back>返回画廊</button><button data-jump-resource="${item.line}">定位到第 ${item.line} 行</button></div>
          <img class="resource-large" src="${previewURL(item)}" alt="${escapeHTML(decodeAssetReference(item.src))}">`;
        body.querySelector('button').focus();
      } else if ('back' in data) draw();
      else if (data.jumpResource) {
        dialog.close();
        doc.editor.jump(Number(data.jumpResource));
      } else if ('openResource' in data) {
        const item = workspace[section][data.openResource];
        dialog.close();
        if (doc.path !== item.path) await runCommand('open-recent', { path: item.path });
        if (item.line && current()?.path === item.path) current().editor.jump(item.line);
      } else if ('reveal' in data || 'trash' in data) {
        const candidate = workspace.unused[data.reveal ?? data.trash];
        button.disabled = true;
        const trash = 'trash' in data;
        try {
          if (await api('resourceAction', doc.id, candidate.token, trash ? 'trash' : 'reveal') && trash) await load(true);
        } finally { button.disabled = false; }
      }
    } catch (error) { notify(error.message, true); }
  });
  await load();
}

// Animated PNG has an acTL chunk before its first frame. GIF and WebP may
// also carry animation, so never flatten either of those formats.
export async function preparePastedImage(file, quality = 'high') {
  if (!['image/png', 'image/jpeg'].includes(file.type)) return file;
  let bitmap;
  try {
    if (file.type === 'image/png') {
      const bytes = new DataView(await file.arrayBuffer());
      for (let i = 8; i + 8 <= bytes.byteLength; i += bytes.getUint32(i) + 12) {
        const kind = bytes.getUint32(i + 4);
        if (kind === 0x6163544c) return file;
        if (kind === 0x49444154) break;
      }
    }
    bitmap = await createImageBitmap(file);
    if (bitmap.width * bitmap.height > 24000000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', webpQualityFor(quality)));
    return result?.type === 'image/webp' && result.size < file.size ? result : file;
  } catch { return file; }
  finally { bitmap?.close(); }
}

// Only edit a standalone, unambiguous Markdown image with no author title.
// Keeping the destination in Markdown preserves the existing Save As logic.
export function installImageResize(current) {
  let handle, dragging = false;
  const hide = () => { if (!dragging) { handle?.remove(); handle = null; } };
  document.addEventListener('pointerover', event => {
    if (dragging || event.target === handle) return;
    hide();
    const image = event.target.closest?.('.md-widget img[data-md-src]');
    if (!image || !image.naturalWidth) return;
    const info = image.closest('.md-widget')._inkstone;
    const doc = current();
    if (!info || info.id !== doc?.id || !/^!\[[^\]\n]*\]\((?:<[^>\n]+>|[^\s()]+)(?: "inkstone-width:\d{1,4}")?\)$/.test(info.source)) return;
    const { from, to, source } = info;
    const view = doc.editor.view;
    const bounds = image.getBoundingClientRect();
    const grip = handle = document.createElement('button');
    grip.className = 'image-width-grip';
    grip.title = grip.ariaLabel = '拖动调整图片宽度，方向键微调';
    grip.style.left = bounds.right - 12 + 'px';
    grip.style.top = bounds.top + bounds.height / 2 - 18 + 'px';
    document.body.append(grip);
    const commit = width => {
      hide();
      if (!image.isConnected || current() !== doc || view.state.doc.sliceString(from, to, '\n') !== source ||
          info.from !== from || info.to !== to) return;
      const insert = source.replace(/(?: "inkstone-width:\d{1,4}")?\)$/, ` "inkstone-width:${width}")`);
      view.dispatch({ changes: { from, to, insert }, userEvent: 'input' });
    };
    const clamp = n => Math.max(24, Math.min(9999, Math.round(n)));
    grip.onkeydown = e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      commit(clamp(bounds.width + (e.key === 'ArrowRight' ? 10 : -10)));
    };
    grip.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      dragging = true;
      let width;
      const previous = image.style.width;
      grip.onpointermove = move => {
        width = clamp(bounds.width + (move.clientX - e.clientX) * 2);
        image.style.width = width + 'px';
        grip.style.left = image.getBoundingClientRect().right - 12 + 'px';
        grip.textContent = width;
      };
      grip.onlostpointercapture = () => {
        image.style.width = previous;
        dragging = false;
        hide();
      };
      grip.onpointerup = () => { if (width && width !== Math.round(bounds.width)) commit(width); };
    };
  });
  document.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
}
