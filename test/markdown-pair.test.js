import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownPairEdit, MARKDOWN_PAIR_TOKENS } from '../src/markdown-pair.js';

test('typing a markdown token inserts an empty pair with the caret between', () => {
  for (const token of MARKDOWN_PAIR_TOKENS) {
    const edit = markdownPairEdit({ text: '', from: 0, to: 0, token });
    assert.deepEqual(edit, { insert: token + token, anchor: 1, head: 1, skip: false }, token);
  }
  assert.deepEqual(markdownPairEdit({ text: 'ab', from: 1, to: 1, token: '*' }), { insert: '**', anchor: 2, head: 2, skip: false });
});

test('typing a token over a selection wraps the selected text', () => {
  const text = '你好世界';
  const edit = markdownPairEdit({ text, from: 0, to: 4, token: '*' });
  assert.deepEqual(edit, { insert: '*你好世界*', anchor: 1, head: 5, skip: false });
  const inline = markdownPairEdit({ text: 'code', from: 1, to: 3, token: '`' });
  assert.equal(inline.insert, '`od`');
});

test('typing the closing token before an identical one moves past it', () => {
  assert.deepEqual(markdownPairEdit({ text: '``', from: 1, to: 1, token: '`' }), { insert: '', anchor: 2, head: 2, skip: true });
  assert.deepEqual(markdownPairEdit({ text: '**x**', from: 1, to: 1, token: '*' }), { insert: '', anchor: 2, head: 2, skip: true });
});

test('code contexts, multiline selections, words and open math suppress pairing', () => {
  assert.equal(markdownPairEdit({ text: '', from: 0, to: 0, token: '`', blocked: true }), null);
  assert.equal(markdownPairEdit({ text: 'a\nb', from: 0, to: 3, token: '*' }), null);
  assert.equal(markdownPairEdit({ text: 'foo', from: 3, to: 3, token: '_' }), null, 'snake_case');
  assert.equal(markdownPairEdit({ text: 'snake ', from: 6, to: 6, token: '_' })?.insert, '__');
  assert.equal(markdownPairEdit({ text: '$x', from: 2, to: 2, token: '$' }), null, 'inside inline math');
  assert.equal(markdownPairEdit({ text: '$x$ y', from: 5, to: 5, token: '$' })?.insert, '$$', 'after a closed span');
  assert.equal(markdownPairEdit({ text: 'a', from: 0, to: 0, token: '=' }), null, 'equals is not paired');
});
