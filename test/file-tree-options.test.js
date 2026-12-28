import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { listMarkdown } = require('../electron/store.cjs');

test('listMarkdown respects hidden files and the markdown-only filter', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-tree-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, '.notes'));
  await fs.writeFile(path.join(root, 'a.md'), '# a\n');
  await fs.writeFile(path.join(root, 'b.txt'), 'b\n');
  await fs.writeFile(path.join(root, 'f.qmd'), '# quarto\n');
  await fs.writeFile(path.join(root, 'g.rmd'), '# rmarkdown\n');
  await fs.writeFile(path.join(root, 'h.apib'), '# api blueprint\n');
  await fs.writeFile(path.join(root, 'i.text'), 'plain text\n');
  await fs.writeFile(path.join(root, 'j.mdx'), '# mdx\n');
  await fs.writeFile(path.join(root, 'c.png'), 'not an image');
  await fs.writeFile(path.join(root, '.hidden.md'), '# hidden\n');
  await fs.writeFile(path.join(root, '.notes', 'd.md'), '# d\n');
  await fs.mkdir(path.join(root, 'docs'));
  await fs.writeFile(path.join(root, 'docs', 'e.markdown'), '# e\n');
  await fs.writeFile(path.join(root, 'data.csv'), 'a,b\n');
  await fs.writeFile(path.join(root, 'draft-1.md'), '# draft\n');
  await fs.mkdir(path.join(root, 'sub'));
  await fs.writeFile(path.join(root, 'sub', 'draft-2.md'), '# draft 2\n');
  await fs.writeFile(path.join(root, 'sub', 'table.csv'), 'c,d\n');

  const names = entries => entries.flatMap(entry => entry.children ? [entry.name, ...names(entry.children)] : [entry.name]);
  const extended = ['f.qmd', 'g.rmd', 'h.apib', 'i.text', 'j.mdx'];
  const markdownOnly = ['f.qmd', 'g.rmd', 'h.apib', 'j.mdx'];
  assert.deepEqual(names(await listMarkdown(root)).sort(), ['a.md', 'b.txt', 'docs', 'draft-1.md', 'draft-2.md', 'e.markdown', ...extended, 'sub'].sort());
  assert.deepEqual(names(await listMarkdown(root, { showHidden: true })).sort(), ['.hidden.md', '.notes', 'a.md', 'b.txt', 'd.md', 'docs', 'draft-1.md', 'draft-2.md', 'e.markdown', ...extended, 'sub'].sort());
  assert.deepEqual(names(await listMarkdown(root, { filter: 'markdown' })).sort(), ['a.md', 'docs', 'draft-1.md', 'draft-2.md', 'e.markdown', ...markdownOnly, 'sub'].sort());
  assert.deepEqual(names(await listMarkdown(root, { showHidden: true, filter: 'markdown' })).sort(), ['.hidden.md', '.notes', 'a.md', 'd.md', 'docs', 'draft-1.md', 'draft-2.md', 'e.markdown', ...markdownOnly, 'sub'].sort());
  // Custom patterns: supported files by default, positive globs add csv, and
  // "!" globs remove drafts anywhere in the tree.
  const custom = await listMarkdown(root, { filter: 'custom', patterns: ['*.csv', '!**/draft-*.md'] });
  assert.deepEqual(names(custom).sort(), ['a.md', 'b.txt', 'data.csv', 'docs', 'e.markdown', ...extended, 'sub', 'table.csv'].sort());
});
