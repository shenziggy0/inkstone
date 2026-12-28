import test from 'node:test';
import assert from 'node:assert/strict';
import { blockBoundsAt, insertParagraphEdit, applyInsertParagraph } from '../src/block-insert.js';

test('blockBoundsAt identifies paragraphs, headings, fences, tables, quotes and lists', () => {
  const text = '# 标题\n\n正文第一行\n第二行\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\n| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |\n\n> 引用一\n> 引用二\n\n- 列表一\n- 列表二';
  const heading = blockBoundsAt(text, 2);
  assert.equal(heading.kind, 'heading');
  assert.equal(text.slice(heading.start, heading.end), '# 标题');

  const paragraph = blockBoundsAt(text, text.indexOf('正文第一行') + 2);
  assert.equal(paragraph.kind, 'paragraph');
  assert.equal(text.slice(paragraph.start, paragraph.end), '正文第一行\n第二行');

  const code = blockBoundsAt(text, text.indexOf('const a = 1') + 3);
  assert.equal(code.kind, 'code');
  assert.ok(text.slice(code.start, code.end).startsWith('```js'));
  assert.ok(text.slice(code.start, code.end).endsWith('```'));

  const table = blockBoundsAt(text, text.indexOf('| 内容 |'));
  assert.equal(table.kind, 'table');
  assert.ok(text.slice(table.start, table.end).startsWith('| 列一 | 列二 |'));
  assert.ok(text.slice(table.start, table.end).endsWith('| 内容 | 内容 |'));

  const quote = blockBoundsAt(text, text.indexOf('引用一'));
  assert.equal(quote.kind, 'quote');
  assert.equal(text.slice(quote.start, quote.end), '> 引用一\n> 引用二');

  const list = blockBoundsAt(text, text.indexOf('列表一'));
  assert.equal(list.kind, 'list');
  assert.equal(text.slice(list.start, list.end), '- 列表一\n- 列表二');
});

test('insertParagraphEdit inserts before and after the enclosing block with a new empty paragraph caret', () => {
  const text = '第一段\n\n第二段\n\n第三段';
  const caret = text.indexOf('第二段') + 1;

  const before = insertParagraphEdit(text, caret, 'before');
  assert.equal(before.from, text.indexOf('第二段'));
  assert.equal(before.to, before.from);
  assert.equal(before.insert, '\n\n');
  const afterBefore = applyInsertParagraph(text, caret, 'before');
  assert.equal(afterBefore.text, '第一段\n\n\n\n第二段\n\n第三段');
  const beforeLines = afterBefore.text.split('\n');
  let offset = 0;
  let cursorLine = '';
  for (const line of beforeLines) {
    if (afterBefore.caret >= offset && afterBefore.caret <= offset + line.length) { cursorLine = line; break; }
    offset += line.length + 1;
  }
  assert.equal(cursorLine, '', '光标应落在新插入的空段上');

  const after = insertParagraphEdit(text, caret, 'after');
  assert.equal(after.from, text.indexOf('第二段') + '第二段'.length);
  assert.equal(after.insert, '\n\n');
  assert.equal(after.caret, after.from + 2, '光标应位于空行之后的新段落起点');
  const afterAfter = applyInsertParagraph(text, caret, 'after');
  assert.equal(afterAfter.text, '第一段\n\n第二段\n\n\n\n第三段');
  const typedAfter = afterAfter.text.slice(0, afterAfter.caret) + '新增段' + afterAfter.text.slice(afterAfter.caret);
  assert.equal(typedAfter, '第一段\n\n第二段\n\n新增段\n\n第三段');
});

test('insertParagraphEdit treats a fenced code block as one block', () => {
  const text = '```js\nconst a = 1;\n```\n正文';
  const caret = text.indexOf('const a');
  const edit = insertParagraphEdit(text, caret, 'after');
  const fenceEnd = text.indexOf('```', 4) + 3;
  assert.equal(edit.from, fenceEnd);
  assert.equal(edit.to, fenceEnd);
});
