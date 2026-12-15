const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { zip } = require('fflate');
const { atomicWrite } = require('./store.cjs');
const { isNetworkPath } = require('./assets.cjs');

const createZip = promisify(zip);

async function savePublication(doc, target, format, bytes) {
  if (isNetworkPath(target) || path.extname(target).toLowerCase() !== '.' + format) {
    throw new Error(`请选择本地 .${format} 文件。`);
  }
  const existing = await fs.stat(target, { bigint: true }).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing) {
    for (const source of [doc.path, doc.sourcePath].filter(Boolean)) {
      const original = await fs.stat(source, { bigint: true }).catch(() => null);
      if (existing.dev === original?.dev && existing.ino === original.ino) throw new Error('不能覆盖原稿，请另存为新文件。');
    }
  }
  await atomicWrite(target, bytes);
  return target;
}

// Send the article across IPC just once. Each screenshot advances the same
// Chromium column layout as the preview, including the visible page number.
function cardPageHTML(html, page) {
  return html.replace('<body>', `<body style="--card-page:${page}">`);
}

async function cardArchive(pictures) {
  const files = {};
  let total = 0;
  let index = 0;
  for await (const png of pictures) {
    total += png.byteLength;
    if (total > 200 * 1024 * 1024) throw new Error('图片合计超过 200 MB，请分篇导出。');
    files[`${String(++index).padStart(2, '0')}.png`] = [png, { level: 0 }];
  }
  return createZip(files);
}

// The caller explicitly picks a local Astro repository. Never infer a user's
// checkout, replace an existing post or run its build/publish hooks.
async function writeBlogPost(repository, markdown, slug) {
  if (!path.isAbsolute(repository) || isNetworkPath(repository) || typeof slug !== 'string' ||
      !/^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,118}[\p{L}\p{N}])?$/u.test(slug) || Buffer.byteLength(slug) > 235) {
    throw new Error('请选择本地博客根目录和有效的网址标识。');
  }
  if (typeof markdown !== 'string' || Buffer.byteLength(markdown) > 2 * 1024 * 1024 ||
      !markdown.startsWith('---\ndraft: true\n') || !markdown.split('\n---\n',1)[0].includes('\nslug: ' + JSON.stringify(slug) + '\n')) {
    throw new Error('请检查文章信息或将文章缩小到 2 MiB 以内。');
  }
  let dir = await fs.realpath(repository);
  if (isNetworkPath(dir)) throw new Error('请选择本地博客目录。');
  for (const name of ['src','content','posts']) {
    dir = path.join(dir, name);
    const stat = await fs.lstat(dir).catch(() => null);
    if (!stat?.isDirectory()) throw new Error('请选择包含 src/content/posts 的博客根目录，不支持符号链接。');
  }
  const refs = require('./resources.cjs').references(markdown);
  if (refs.images.some(({src}) => !/^(?:https:\/\/|\/(?!\/))/i.test(src))) {
    throw new Error('请先将本地配图上传至博客并替换图片地址，或另存为草稿。');
  }
  const file = path.join(dir, slug + '.md');
  const temp = path.join(dir, '.' + require('node:crypto').randomUUID() + '.tmp');
  await fs.writeFile(temp, markdown.replace('draft: true', 'draft: false'), {flag:'wx'});
  try {
    await fs.link(temp, file);
    return file;
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('同名文章已存在，请更换网址标识。原文件未修改。');
    throw error;
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}

function registerPublish({ handle, getStore, win, dialog, captureExportPng }) {
  async function choose(doc, format, label) {
    const stem = path.parse(doc.path || doc.suggestedName || doc.name || '未命名').name
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 56);
    const result = await dialog.showSaveDialog(win(), {
      defaultPath: `${stem}-${label}.${format}`,
      filters: [{ name: label, extensions: [format] }]
    });
    return result.canceled ? null : result.filePath;
  }

  handle('publishDraft', async (id, markdown) => {
    const doc = { ...getStore().get(id) };
    if (typeof markdown !== 'string' || !markdown.startsWith('---\ndraft: true\n') || Buffer.byteLength(markdown) > 2 * 1024 * 1024) {
      throw new Error('博客草稿格式无效或超过 2 MiB。');
    }
    const target = await choose(doc, 'md', '博客草稿');
    return target ? savePublication(doc, target, 'md', markdown) : null;
  });

  handle('publishPost', async (id, markdown, slug) => {
    getStore().get(id);
    const selection = await dialog.showOpenDialog(win(), { title: '选择本地博客根目录', properties: ['openDirectory'] });
    if (selection.canceled || !selection.filePaths.length) return null;
    const repository = selection.filePaths[0];
    const result = await dialog.showMessageBox(win(), { type: 'question', buttons: ['取消', '写入本地博客'],
      defaultId: 0, cancelId: 0, message: '创建可发布的本地文章？',
      detail: `将在 ${repository}/src/content/posts/ 中新建 ${slug}.md，设为 draft: false。墨页不会提交或推送。如果目录配置了自动部署，文章可能随之公开。` });
    return result.response === 1 ? writeBlogPost(repository, markdown, slug) : null;
  });

  handle('publishCards', async (id, request) => {
    const doc = { ...getStore().get(id) };
    const { html, pages, width } = request || {};
    if (typeof html !== 'string' || html.length > 50 * 1024 * 1024 || !html.includes('<body>') || width !== 720) {
      throw new Error('图文卡片内容无效或超过 50 MB。');
    }
    if (!Number.isInteger(pages) || pages < 1 || pages > 50) throw new Error('每次最多打包 50 页，请分篇导出。');
    const target = await choose(doc, 'zip', '图文卡片');
    if (!target) return null;
    async function* screenshots() {
      for (let page = 0; page < pages; page++) {
        yield await captureExportPng(doc, cardPageHTML(html, page), width, { fitArticle: true });
      }
    }
    return savePublication(doc, target, 'zip', await cardArchive(screenshots()));
  });
}

module.exports = { writeBlogPost, registerPublish, cardArchive, cardPageHTML, savePublication };
