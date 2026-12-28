import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  MARKDOWN_EXTENSIONS,
  PLAIN_TEXT_EXTENSIONS,
  SUPPORTED_EXTENSIONS,
  isMarkdownExtension,
  isPlainTextExtension,
  isSupportedDocument
} = require('../electron/file-types.cjs');

test('Typora 1.14.18 recognises all 13 Markdown and 2 plain-text extensions', () => {
  assert.deepEqual([...MARKDOWN_EXTENSIONS], [
    'md', 'markdown', 'mmd', 'mdown', 'mkd', 'mdwn', 'mdtxt', 'mdtext',
    'rmarkdown', 'rmd', 'apib', 'qmd', 'mdx'
  ]);
  assert.deepEqual([...PLAIN_TEXT_EXTENSIONS], ['txt', 'text']);
  assert.deepEqual([...SUPPORTED_EXTENSIONS], [...MARKDOWN_EXTENSIONS, ...PLAIN_TEXT_EXTENSIONS]);
  for (const extension of MARKDOWN_EXTENSIONS) {
    assert.equal(isMarkdownExtension(`note.${extension}`), true, `.${extension} 应为 Markdown`);
    assert.equal(isMarkdownExtension(`NOTE.${extension.toUpperCase()}`), true, `.${extension} 应忽略大小写`);
    assert.equal(isPlainTextExtension(`note.${extension}`), false);
    assert.equal(isSupportedDocument(`note.${extension}`), true);
  }
  for (const extension of PLAIN_TEXT_EXTENSIONS) {
    assert.equal(isPlainTextExtension(`note.${extension}`), true, `.${extension} 应为纯文本`);
    assert.equal(isMarkdownExtension(`note.${extension}`), false);
    assert.equal(isSupportedDocument(`note.${extension}`), true);
  }
});

test('unsupported document extensions and bare paths are rejected', () => {
  for (const name of ['note.pdf', 'note.js', 'note.html', 'note.md.bak', '.md', 'md', 'note.', '', null, undefined, 42]) {
    assert.equal(isSupportedDocument(name), false, `${String(name)} 不应识别为文档`);
  }
  assert.equal(isMarkdownExtension('note.txt'), false);
  assert.equal(isPlainTextExtension('note.md'), false);
});

test('package.json fileAssociations cover all 13 Markdown and both plain-text algorithms', async () => {
  const pkg = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const associations = pkg.build?.fileAssociations || [];
  const markdown = associations.find(entry => entry.mimeType === 'text/markdown' || /markdown/i.test(entry.name || ''));
  const plain = associations.find(entry => entry.mimeType === 'text/plain' || /plain/i.test(entry.name || ''));
  assert.ok(markdown, '应注册 Markdown 文件关联');
  assert.ok(plain, '应注册纯文本文件关联');
  for (const extension of MARKDOWN_EXTENSIONS) assert.ok(markdown.ext.includes(extension), `关联应包含 .${extension}`);
  for (const extension of PLAIN_TEXT_EXTENSIONS) assert.ok(plain.ext.includes(extension), `纯文本关联应包含 .${extension}`);
});
