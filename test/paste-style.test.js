import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMatchedPaste, htmlToPlainText } from '../src/paste-style.js';

test('htmlToPlainText strips scripts, inline styles and tags', () => {
  const html = '<style>p{color:red}</style><p style="color:red"><strong>Hello</strong> <span style="font-size:20px">world</span></p><script>alert(1)</script>';
  assert.equal(htmlToPlainText(html).trim(), 'Hello world');
  assert.equal(htmlToPlainText('<p>A&amp;B&nbsp;&#x4E2D;</p>').trim(), 'A&B 中');
});

test('cleanMatchedPaste normalises newlines, zero-width characters and trailing spaces', () => {
  const input = '第一行  \r\n\u200B第二行\r\n\n\n\n第三行\uFEFF';
  assert.equal(cleanMatchedPaste({ text: input }), '第一行\n第二行\n\n第三行');
});

test('cleanMatchedPaste prefers the cleaned HTML flavour for rich clipboard content', () => {
  const html = '<div style="font-family: serif"><p><em>斜体</em> 文本</p><p>第二段</p></div>';
  assert.equal(cleanMatchedPaste({ text: '原始文本', html }), '斜体 文本\n\n第二段');
});

test('cleanMatchedPaste keeps clipboard text verbatim inside code fences', () => {
  const text = 'const a = 1;\u200B\r\nconst b = 2;';
  assert.equal(cleanMatchedPaste({ text, html: '<b>ignored</b>', inCode: true }), 'const a = 1;\u200B\nconst b = 2;');
});
