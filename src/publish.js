import './publish.css';
import { escapeHTML, renderMarkdown, renderDiagrams } from './markdown.js';
import { frontMatterBounds, yamlScalar } from '../electron/front-matter.mjs';

const themes = {
  lake: ['湖蓝', '#f5f9ff', '#20314a', '#185b9c', '#e4edf8'],
  paper: ['纸白', '#ffffff', '#28313e', '#28588b', '#eef3f8'],
  pine: ['松绿', '#f3f9f6', '#253c38', '#176653', '#e2f1eb'],
  sand: ['暖杏', '#fff9ef', '#41352e', '#914526', '#f4eadc'],
  night: ['夜色', '#192536', '#e2e9f3', '#96c7ff', '#28394f']
};
const templates = {
  wechat: ['微信公众号', 'paper', 16, 18],
  tech: ['技术博客', 'lake', 17, 16],
  paper: ['学术论文', 'paper', 16, 12],
  poster: ['文章长图', 'pine', 20, 24],
  cards: ['小红书图文卡片', 'sand', 26, 24],
  draft: ['博客草稿（Markdown）']
};
const CARD_WIDTH = 720;
const COLUMN_GAP = 56;

// Import only the fields shown on the draft form. Private front matter such
// as local asset roots must never leak into the handoff.
function blogFields(source, article, name) {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const bounds = frontMatterBounds(normalized);
  const meta = bounds ? normalized.slice(bounds.openEnd + 1, bounds.closeStart) : '';
  const body = bounds ? normalized.slice(bounds.closeStart).replace(/^[^\n]*\n?/, '') : normalized;
  const field = key => yamlScalar(meta.match(new RegExp(`^${key}[ \\t]*:[ \\t]*(.*)$`, 'm'))?.[1]);
  const title = field('title') || article.querySelector('h1,h2')?.textContent.trim() || name.replace(/\.(md|markdown)$/i, '');
  const description = field('description') || [...(article.querySelector('p')?.textContent.trim() || title)].slice(0, 120).join('');
  const tagLines = meta.match(/^tags:[ \t]*\n((?:[ \t]*-[ \t]+[^\n]+\n?)+)/m)?.[1];
  const rawTags = tagLines ? tagLines.trim().split(/^[ \t]*-[ \t]+/m) : (field('tags') || '').replace(/^\[|\]$/g, '').split(',');
  const tags = rawTags.map(yamlScalar).filter(Boolean).join('，');
  const slug = [...(field('slug') || title).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-/, '')]
    .slice(0, 120).join('').replace(/-$/, '') || 'article';
  const today = new Date();
  const publishedAt = field('publishedAt')?.slice(0, 10) || new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return { title, description, tags, slug, publishedAt, body };
}

function blogDraft(form, body) {
  const fields = Object.fromEntries(new FormData(form));
  const { title, description, slug, publishedAt, tags } = fields;
  if (!title.trim() || !description.trim() || !publishedAt || !body.trim()) throw new Error('请补全标题、摘要、日期和正文。');
  if (!/^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,118}[\p{L}\p{N}])?$/u.test(slug)) throw new Error('网址标识限 120 字，请用文字或数字，以短横线连接。');
  const metadata = {
    draft: true, title: title.trim(), description: description.trim(), publishedAt, slug,
    tags: [...new Set(tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))]
  };
  // JSON literals are valid YAML values. A newline or a colon in a title
  // cannot introduce another key, including a second draft flag.
  const yaml = Object.entries(metadata).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n');
  const markdown = `---\n${yaml}\n---\n${body}`;
  if (new TextEncoder().encode(markdown).length > 2 * 1024 * 1024) throw new Error('草稿超过博客的 2 MiB 导入上限。');
  return markdown;
}

// Start with the editor's sanitized rendering, still inside an inert template.
// Drop CSS, loadable elements and app attributes BEFORE mounting the preview.
// Keep local images and native MathML, which needs no external CSS or fonts.
function prepareArticle(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const fragment = template.content;
  for (const node of fragment.querySelectorAll('.katex')) {
    const math = node.querySelector('math');
    if (math) node.replaceWith(math);
  }
  for (const node of fragment.querySelectorAll('input[type=checkbox]')) node.replaceWith(node.checked ? '☑ ' : '☐ ');
  for (const node of fragment.querySelectorAll('style,script,svg,iframe,object,embed,link,video,audio,source,template,.code-language')) node.remove();
  const tags = new Set('a abbr b blockquote br caption code dd del div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img kbd li mark nav ol p pre s section small span strong sub sup table tbody td tfoot th thead tr u ul'.split(' '));
  let skipped = 0;
  for (const node of fragment.querySelectorAll('*')) {
    const math = node.namespaceURI === 'http://www.w3.org/1998/Math/MathML';
    if (!math && !tags.has(node.localName)) { node.replaceWith(...node.childNodes); continue; }
    for (const { name, value } of [...node.attributes]) {
      if (math && /^(?:display|mathvariant|stretchy|accent|columnalign|columnspacing|rowspacing|encoding)$/.test(name)) continue;
      if (node.matches('img') && ['src', 'alt'].includes(name)) continue;
      if (node.matches('a') && name === 'href' && /^(?:https?:\/\/|mailto:|#)/i.test(value)) continue;
      if (name === 'class' && node.matches('span') && /^hljs-[\w-]+$/.test(value)) continue;
      if (name === 'class' && node.matches('pre') && value === 'diagram') continue;
      // Mermaid can embed image URLs in its source. Keep such fences as code.
      if (name === 'class' && node.matches('pre') && value === 'mermaid' && !/(?:https?:|\/\/|url\s*\(|@import|img\s*:|<img)/i.test(node.textContent)) continue;
      if (node.matches('pre.diagram') && name === 'data-diagram' && /^(sequence|flow)$/.test(value)) continue;
      if (name === 'id' || ['colspan', 'rowspan', 'start'].includes(name)) continue;
      node.removeAttribute(name);
    }
    if (node.matches('img') && !/^(inkstone-asset:\/\/|data:image\/(?:png|gif|jpeg|webp|avif);base64,)/i.test(node.getAttribute('src') || '')) {
      node.replaceWith(`〔${node.alt || '图片'} · 未加载〕`);
      skipped++;
    }
  }
  return { fragment, skipped };
}

// The same ordered declarations power the shadow preview, the standalone
// documents and the inline rich text pasted into the WeChat editor.
function typography(mode, palette, size, gap) {
  const [, paper, ink, accent, tint] = themes[palette];
  const academic = mode === 'paper';
  const family = academic ? 'Georgia,"Songti SC","SimSun",serif' : '-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';
  const title = academic ? ink : accent;
  return {
    '.prose': `font:400 ${size}px/${academic ? 1.95 : 1.75} ${family};color:${ink};background:${paper};overflow-wrap:anywhere;text-align:left`,
    'h1,h2,h3,h4,h5,h6': `font-weight:700;line-height:1.4;margin:1.25em 0 .6em;color:${title};break-after:avoid`,
    h1: `font-size:1.72em;margin:0 0 .8em;${academic ? 'text-align:center' : ''}`,
    h2: `font-size:1.32em;${academic ? '' : `padding-left:.55em;border-left:4px solid ${accent}`}`,
    h3: 'font-size:1.12em',
    'p,ol,ul,pre,table,blockquote,figure': `margin:0 0 ${gap}px;orphans:2;widows:2`,
    p: academic ? 'text-indent:2em;text-align:justify' : 'letter-spacing:.02em',
    'ol,ul': 'padding-left:1.5em',
    'li p,blockquote p': 'margin-bottom:.25em;text-indent:0',
    'a,strong': `color:${title}`,
    blockquote: `border-left:3px solid ${accent};background:${tint};padding:.7em 1em`,
    hr: `border:0;border-top:1px solid ${accent};margin:1.5em 0`,
    'pre,code': `font: .9em/1.6 Menlo,Consolas,monospace;background:${tint};border-radius:.3em;padding:.1em .25em`,
    pre: 'white-space:pre-wrap;overflow-wrap:anywhere;padding:.85em;tab-size:2',
    'pre code': 'font-size:1em;padding:0',
    '.hljs-keyword,.hljs-title,.hljs-number,.hljs-string,.hljs-attr': `color:${accent};font-weight:600`,
    'pre:has(svg)': 'background:none;padding:0;white-space:normal;break-inside:avoid',
    'img,pre svg': `display:block;max-width:100%;margin:auto;height:auto;object-fit:contain;${mode === 'cards' ? 'max-height:720px' : ''}`,
    table: 'width:100%;table-layout:fixed;border-collapse:collapse;font-size:.9em',
    'th,td': `border:1px solid ${accent};padding:.35em .55em;text-indent:0`,
    th: `background:${tint}`,
    'tr,math': 'break-inside:avoid',
    'math[display="block"]': 'margin:1em auto'
  };
}

function sheetCSS(rules, palette, mode) {
  const [, paper, , accent] = themes[palette];
  const cards = mode === 'cards';
  return `
    [hidden]{display:none!important}
    html,body{margin:0;background:${paper};print-color-adjust:exact}
    .sheet{box-sizing:border-box;color-scheme:light;background:${paper};padding:48px;margin:0 auto;max-width:100%}
    .byline{font:500 18px/1.4 -apple-system,"Segoe UI",sans-serif;display:flex;justify-content:space-between;align-items:center;gap:1em;color:${accent};border-top:1px solid currentColor;padding-top:16px}
    .byline span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    ${Object.entries(rules).map(([selector, css]) => `${selector}{${css}}`).join('\n')}
    ${cards ? `
      .sheet{height:960px;padding:54px ${COLUMN_GAP}px 42px;overflow:hidden}
      .frame{height:796px;overflow:clip}
      .prose{height:100%;column-count:1;column-fill:auto;column-gap:${COLUMN_GAP}px;transform:translateX(calc(var(--card-page,0) * (-100% - ${COLUMN_GAP}px)))}
      .byline{margin-top:16px;counter-reset:page-index var(--card-page,0)}
      .byline::after{counter-increment:page-index;content:counter(page-index,decimal-leading-zero) "  /  " attr(data-pages);white-space:pre;flex:none;font-variant-numeric:tabular-nums}
    ` : ''}
    @page{size:A4;margin:20mm 18mm}
    @media print{.sheet{width:auto!important;padding:0}}
  `;
}

export function wechatHTML(article, palette, size, gap) {
  const rules = typography('wechat', palette, size, gap);
  const copy = article.cloneNode(true);
  for (const [selector, declarations] of Object.entries(rules)) {
    const matches = selector === '.prose' ? [copy] : copy.querySelectorAll(selector);
    for (const node of matches) node.style.cssText += ';' + declarations;
  }
  for (const node of copy.querySelectorAll('[data-source]')) node.removeAttribute('data-source');
  return copy.outerHTML;
}

export function publicationHTML(name, sheet, style, page = null) {
  const start = Number.isInteger(page) ? `<body style="--card-page:${page}">` : '<body>';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'">
    <title>${escapeHTML(name)}</title><style>${style.textContent}</style></head>${start}${sheet.outerHTML}</body></html>`;
}

const dialogBody = () => `
  <div id="publish">
    <div class="publish-preview">
      <div class="publish-bar">
        <strong>导出预览</strong>
        <div id="publish-pager" hidden>
          <button type="button" id="publish-prev" aria-label="上一张">‹</button>
          <span aria-live="polite"></span>
          <button type="button" id="publish-next" aria-label="下一张">›</button>
        </div>
        <span id="publish-scale"></span>
      </div>
      <div class="publish-scroll" tabindex="0" aria-label="排版预览">
        <div class="publish-bounds"><div class="publish-paper" inert></div></div>
        <pre class="publish-markdown" hidden></pre>
      </div>
    </div>
    <div class="publish-options">
      <label>发布方式<select id="publish-mode">
        ${Object.entries(templates).map(([key,[label]]) => `<option value="${key}">${label}</option>`).join('')}
      </select></label>
      <div id="publish-design">
        <label>配色<select id="publish-theme">${Object.entries(themes).map(([key,[label]]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
        <label>正文字号 <output for="publish-size"></output><input id="publish-size" type="range" min="13" max="34"></label>
        <label>段落间距 <output for="publish-gap"></output><input id="publish-gap" type="range" min="4" max="40"></label>
        <label>页底水印<input id="publish-mark" maxlength="32" placeholder="署名或账号（选填）"></label>
      </div>
      <form id="publish-fields" hidden>
        <label>文章标题<input name="title" required></label>
        <label>摘要<textarea name="description" rows="3" required></textarea></label>
        <label>网址标识<input name="slug" required></label>
        <label>页面显示日期<input name="publishedAt" type="date" required></label>
        <label>标签<input name="tags" placeholder="用逗号分隔"></label>
      </form>
      <p class="publish-hint"></p>
    </div>
    <div class="dialog-actions">
      <span role="status"></span>
      <button id="publish-alt" hidden></button>
      <button id="publish-save" class="primary" disabled>准备中…</button>
    </div>
  </div>`;

function downloadDraft(markdown, slug) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  link.download = slug + '-草稿.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return link.download;
}

export async function openPublish({ current, api, showDialog, notify, flush, displayName, ensureRenderers, prefs, native }) {
  const doc = current();
  if (!doc) return;
  doc.editor.commitActiveCell();
  const source = doc.content;
  const name = displayName(doc);
  if (!source.trim()) return notify('请先输入正文。', true);
  showDialog('排版与发布', dialogBody());
  const root = document.querySelector('#app > dialog#dialog > #dialog-content > #publish');
  const dialog = root.closest('dialog');
  const $ = selector => root.querySelector(selector);
  const mode = $('#publish-mode');
  const theme = $('#publish-theme');
  const size = $('#publish-size');
  const gap = $('#publish-gap');
  const mark = $('#publish-mark');
  const fields = $('#publish-fields');
  const status = $('[role=status]');
  const save = $('#publish-save');
  const alt = $('#publish-alt');
  const scroll = $('.publish-scroll');
  const bounds = $('.publish-bounds');
  const raw = $('.publish-markdown');
  const paper = $('.publish-paper');
  const pager = $('#publish-pager');
  const prev = $('#publish-prev');
  const next = $('#publish-next');
  const shadow = paper.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<style></style><div class="sheet"><div class="frame"><section class="prose"></section></div><div class="byline"><span></span></div></div>';
  const style = shadow.querySelector('style');
  const sheet = shadow.querySelector('.sheet');
  const article = shadow.querySelector('.prose');
  const footer = shadow.querySelector('.byline');
  // Preview content never participates in app click delegation or navigation.
  paper.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); }, true);
  fields.addEventListener('submit', event => event.preventDefault());

  let page = 0;
  let pages = 1;
  let width, body, warning;
  let busy = false;
  const active = () => root.isConnected && dialog.open;
  function fit() {
    if (!active() || bounds.hidden || !width) return;
    const scale = Math.max(.1, Math.min(1, (scroll.clientWidth - 32) / width,
      mode.value === 'cards' ? Math.max(.3, (scroll.clientHeight - 32) / 960) : 1));
    bounds.style.width = `${width * scale}px`;
    bounds.style.height = `${sheet.offsetHeight * scale}px`;
    paper.style.transform = `scale(${scale})`;
    $('#publish-scale').textContent = `${mode.value === 'cards' ? '3∶4 · ' : ''}${Math.round(scale * 100)}%`;
  }

  function turn(index) {
    page = Math.max(0, Math.min(index, pages - 1));
    paper.style.setProperty('--card-page', page);
    footer.dataset.pages = String(pages).padStart(2, '0');
    pager.querySelector('span').textContent = `${page + 1} / ${pages}`;
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
  }

  function paint() {
    const key = mode.value;
    const cards = key === 'cards';
    const draft = key === 'draft';
    const image = cards || key === 'poster';
    const actions = {
      wechat: ['复制到公众号', '导出 HTML'], tech: ['导出 HTML', native && '导出 PDF'],
      paper: native ? ['导出 PDF', '导出 HTML'] : ['导出 HTML'],
      poster: ['导出长图 PNG'], cards: ['打包全部 PNG', '导出当前页'], draft: ['另存为草稿 .md', native && '写入本地博客…']
    };
    const hints = {
      wechat: '粘贴到公众号编辑器后，请核对图片、公式和链接。',
      tech: '保留代码高亮、表格和引用，适合技术文章。',
      paper: '使用衬线字体和首行缩进。PDF 按 A4 纸张分页。',
      poster: '整篇文章导出为一张 PNG。篇幅过长时可改用图文卡片。',
      cards: '按 3∶4 自动分页。可逐页预览，或打包为按页码排列的 PNG 压缩包。',
      draft: '草稿可导入博客后台。本地博客支持 Astro 的 src/content/posts，需先上传配图。写入前会再次确认，不自动推送。'
    };
    $('#publish-design').hidden = draft;
    mark.closest('label').hidden = !image;
    fields.hidden = !draft;
    pager.hidden = !cards;
    bounds.hidden = draft;
    raw.hidden = !draft;
    $('.publish-hint').textContent = hints[key];
    save.textContent = actions[key][0];
    alt.hidden = !actions[key][1] || image && !native;
    alt.textContent = actions[key][1] || '';
    save.disabled = busy || image && !native;
    alt.disabled = busy;
    status.textContent = image && !native ? '请在桌面版导出图片。' : draft ? '本地草稿 · draft: true' : warning;
    if (draft) {
      $('#publish-scale').textContent = 'Markdown';
      try { raw.textContent = blogDraft(fields, body); }
      catch (error) { save.disabled = true; status.textContent = error.message; raw.textContent = body; }
      return;
    }

    width = cards ? CARD_WIDTH : key === 'wechat' ? 480 : image ? 840 : 760;
    paper.style.width = sheet.style.width = `${width}px`;
    const rules = typography(key, theme.value, size.value, gap.value);
    style.textContent = sheetCSS(rules, theme.value, key);
    footer.hidden = !cards && (!image || !mark.value.trim());
    footer.firstChild.textContent = image ? mark.value.trim() : '';
    $('[for=publish-size]').value = size.value + ' px';
    $('[for=publish-gap]').value = gap.value + ' px';
    if (cards) {
      pages = Math.max(1, Math.round((article.scrollWidth + COLUMN_GAP) / (article.offsetWidth + COLUMN_GAP)));
      turn(page);
      if (pages > 50) { save.disabled = true; status.textContent = '每次最多打包 50 页，可单独导出当前页。'; }
    }
    fit();
  }

  function preset() {
    page = 0;
    scroll.scrollTop = 0;
    if (mode.value !== 'draft') {
      const [, color, font, space] = templates[mode.value];
      theme.value = color;
      size.value = font;
      gap.value = space;
    }
    paint();
  }

  async function output(secondary) {
    if (busy || !active()) return;
    const key = mode.value;
    if (current() !== doc || doc.content !== source) {
      status.textContent = '原稿已有变化，请重新打开排版预览。';
      return;
    }
    busy = true;
    save.disabled = alt.disabled = true;
    $('.publish-options').inert = true;
    pager.inert = true;
    status.textContent = '正在准备…';
    let message = '';
    let resultPath;
    try {
      if (key === 'wechat' && !secondary) {
        if (!native && !navigator.clipboard?.write) throw new Error('当前浏览器不支持富文本复制，请使用桌面版。');
        await api('writeClipboard', { text: article.innerText, html: wechatHTML(article, theme.value, size.value, gap.value), publishId: doc.id });
        message = '已复制排版，可粘贴到公众号编辑器。';
      } else if (key === 'draft') {
        const markdown = blogDraft(fields, body);
        const slug = fields.elements.slug.value;
        const file = secondary ? await api('publishPost', doc.id, markdown, slug)
          : native ? await api('publishDraft', doc.id, markdown) : downloadDraft(markdown, slug);
        if (file) message = secondary ? `已写入本地博客，尚未推送 · ${file}` : `已导出本地草稿 · ${file}`;
      } else {
        const cards = key === 'cards';
        const packageAll = cards && !secondary;
        const format = cards || key === 'poster' ? 'png' :
          (key === 'paper' && native && !secondary || key === 'tech' && secondary) ? 'pdf' : 'html';
        const html = publicationHTML(name, sheet, style, cards && secondary ? page : null);
        const file = packageAll
          ? await api('publishCards', doc.id, { html, pages, width })
          : await api('exportDocument', doc.id, format, { html, width, fitArticle: format === 'png' });
        if (file) {
          message = `已导出 · ${file}`;
          if (!packageAll) resultPath = file;
        }
      }
      if (message) {
        if (active()) dialog.close();
        notify(message, false, resultPath);
      }
    } catch (error) { message = error.message; }
    finally {
      busy = false;
      $('.publish-options').inert = pager.inert = false;
      if (active()) {
        paint();
        if (message) status.textContent = message;
      }
    }
  }

  $('.publish-options').inert = true;
  try {
    await Promise.all([flush(doc), ensureRenderers(source)]);
    if (!active()) return;
    const prepared = prepareArticle(renderMarkdown(source, doc.id, { chrome: false, mathNumbering: !!prefs.mathNumbering }));
    article.append(prepared.fragment);
    const metadata = blogFields(source, article, name);
    body = metadata.body;
    for (const input of fields.elements) input.value = metadata[input.name];
    const images = [...article.querySelectorAll('img')];
    await Promise.all([renderDiagrams(article), ...images.map(async img => {
      try { await img.decode(); }
      catch { img.replaceWith(`〔${img.alt || '图片'} · 未加载〕`); prepared.skipped++; }
    })]);
    if (!active()) return;
    warning = prepared.skipped ? `离线预览中有 ${prepared.skipped} 张图片未加载，导出将保留文字提示。` : '';
    preset();
    save.disabled = alt.disabled = true;
    await document.fonts.ready;
    if (!active()) return;
    paint();
    $('.publish-options').inert = false;
    const resize = new ResizeObserver(fit);
    resize.observe(scroll);
    dialog.addEventListener('close', () => resize.disconnect(), { once: true });
    $('.publish-options').addEventListener('input', event => event.target === mode ? preset() : paint());
    prev.addEventListener('click', () => turn(page - 1));
    next.addEventListener('click', () => turn(page + 1));
    save.addEventListener('click', () => output(false));
    alt.addEventListener('click', () => output(true));
  } catch (error) {
    if (active()) { status.textContent = error.message; save.textContent = '预览失败'; }
  }
}
