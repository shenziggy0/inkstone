import test from 'node:test';
import assert from 'node:assert/strict';
import { nextFootnoteNumber, insertFootnote } from '../src/footnote-insert.js';

test('nextFootnoteNumber returns max existing number plus one', () => {
  assert.equal(nextFootnoteNumber('没有脚注'), 1);
  assert.equal(nextFootnoteNumber('正文[^2] 与 [^7]\n\n[^7]: 定义'), 8);
  assert.equal(nextFootnoteNumber('[^0] 不算正整数'), 1);
  assert.equal(nextFootnoteNumber('[^3]: 只定义'), 4);
});

test('insertFootnote inserts the reference at the caret and appends the definition at the end', () => {
  const result = insertFootnote('正文内容', 4);
  assert.equal(result.number, 1);
  assert.equal(result.text, '正文内容[^1]\n\n[^1]: ');
  assert.equal(result.caret, result.text.length);
  assert.equal(result.reference, '[^1]');
  assert.equal(result.definition, '[^1]: ');
});

test('insertFootnote continues numbering and reuses an existing trailing blank line', () => {
  const source = '已有[^2]\n\n[^2]: 旧定义\n\n';
  const result = insertFootnote(source, source.indexOf('已有'));
  assert.equal(result.number, 3);
  assert.ok(result.text.startsWith('[^3]已有[^2]'));
  assert.ok(result.text.endsWith('[^2]: 旧定义\n\n[^3]: '));
  assert.equal(result.caret, result.text.length);
});
