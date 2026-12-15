import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { undo, redo, history } from '@codemirror/commands';
import { movedParagraphRange, paragraphMoves, paragraphRanges, paragraphTransaction } from '../src/paragraph.js';
import { prepareDocument } from '../src/markdown.js';
import { applyEol, createEolContext, toLf } from '../src/eol.js';

function parse(source, selection, extensions = []) {
  const state = EditorState.create({ doc: toLf(source), selection, extensions: [history(), ...extensions] });
  const blocks = paragraphRanges(state.doc, prepareDocument(state.doc.toString(), 'journal').tokens);
  return { state, blocks };
}

test('完整旋转多行正文，保留 Markdown、BOM、CRLF、分隔空行和末尾换行，支持整次撤销与重做', () => {
  const text = '\uFEFF第一段🌊\r\n再写一行\r\n \r\n第二段 **加粗**\r\n\r\n\r\n第三段\r\n';
  const expected = '\uFEFF第二段 **加粗**\r\n \r\n第三段\r\n\r\n\r\n第一段🌊\r\n再写一行\r\n';
  const { state, blocks } = parse(text, { anchor: 3 });
  assert.equal(blocks.length, 3);
  let current = state.update(paragraphTransaction(state, blocks, 0, 2)).state;
  assert.equal(applyEol(current.doc.toString(), createEolContext(text)), expected);
  assert.equal(current.selection.main.head, current.doc.toString().indexOf('第一段') + 2);
  const dispatch = tr => { current = tr.state; };
  assert.ok(undo({ state: current, dispatch }));
  assert.equal(current.doc.toString(), toLf(text));
  assert.equal(current.selection.main.head, 3);
  assert.ok(redo({ state: current, dispatch }));
  assert.equal(current.doc.toString(), toLf(expected));
});

test('只允许相邻的独立顶层段，不跨越列表、代码、表格、标题、引用或隐藏定义', () => {
  for (const block of [
    '# 标题', '> 引文\n>\n> 引文二', '1. 首项\n   - 子项', '~~~js\nconst x = 3;\n~~~', '    独立代码',
    '| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |', '[ref]: https://example.org', '[^fn]: 注释', '[TOC]',
    '<div>原始 HTML</div>', '含 `x = 1` 代码', '![图片](a.jpg)', '$$\nx+1\n$$'
  ]) {
    const { state, blocks } = parse('第一段\n\n' + block + '\n\n末尾段');
    assert.equal(blocks.length, 2, block);
    assert.equal(paragraphTransaction(state, blocks, 0, 1), null, block);
  }
});

test('拒绝未分隔段落、只读、选区、无效位置和无意义移动', () => {
  const source = '一\n\n二';
  const { state, blocks } = parse(source);
  assert.equal(parse('标题\n---\n正文\n\n末尾段').blocks.length, 1);
  for (const [a, b] of [[0, 0], [-1, 0], [0, 2]]) assert.equal(paragraphTransaction(state, blocks, a, b), null);
  const selected = parse(source, { anchor: 0, head: 1 });
  assert.equal(paragraphTransaction(selected.state, blocks, 0, 1), null);
  const readOnly = parse(source, undefined, [EditorState.readOnly.of(true)]);
  assert.equal(paragraphTransaction(readOnly.state, blocks, 0, 1), null);
  const repeated = parse('相同\n\n相同');
  assert.equal(paragraphTransaction(repeated.state, repeated.blocks, 0, 1), null);
});

test('上移保留源段的光标位置和没有结尾换行的文件', () => {
  const { state, blocks } = parse('第一段\n\n二\n\n第三个段落', { anchor: 11 });
  const moved = state.update(paragraphTransaction(state, blocks, 2, 0)).state;
  assert.equal(moved.doc.toString(), '第三个段落\n\n第一段\n\n二');
  assert.equal(moved.selection.main.head, 3);
});

test('相同短语在不同段落中出现时，续写提示在移动、撤销和重做后仍指向原段', () => {
  const source = '甲：去海边\n\n乙：明天去海边\n\n丙：还要再去海边';
  const { state, blocks } = parse(source, undefined, paragraphMoves(state => prepareDocument(state.doc.toString(), 'journal').tokens));
  let current = state;
  let anchors = Array.from(source.matchAll(/去海边/g), match => ({ from: match.index, to: match.index + 3 }));
  const dispatch = tr => {
    current = tr.state;
    anchors = anchors.map(anchor => movedParagraphRange({ transactions: [tr] }, anchor));
    for (const [index, anchor] of anchors.entries()) {
      assert.equal(current.doc.sliceString(anchor.from, anchor.to), '去海边');
      assert.equal(current.doc.lineAt(anchor.from).text[0], '甲乙丙'[index]);
    }
  };
  dispatch(current.update(paragraphTransaction(current, blocks, 0, 2)));
  assert.ok(undo({ state: current, dispatch }));
  assert.ok(redo({ state: current, dispatch }));
});
