import test from 'node:test';
import assert from 'node:assert/strict';
import { smartPunctuationEdit } from '../src/smart-punctuation.js';

test('smart quotes open and close from the surrounding characters', () => {
  assert.deepEqual(smartPunctuationEdit('', '"', { quotes: true }), { remove: 0, insert: '“' });
  assert.deepEqual(smartPunctuationEdit('He said ', '"', { quotes: true }), { remove: 0, insert: '“' });
  assert.deepEqual(smartPunctuationEdit('hello', '"', { quotes: true }), { remove: 0, insert: '”' });
  assert.deepEqual(smartPunctuationEdit('(', "'", { quotes: true }), { remove: 0, insert: '‘' });
  assert.deepEqual(smartPunctuationEdit('it', "'", { quotes: true }), { remove: 0, insert: '’' });
});

test('smart dashes convert the pending hyphen run when the next character arrives', () => {
  assert.deepEqual(smartPunctuationEdit('a--', 'b', { dashes: true }), { remove: 2, insert: '–b' });
  assert.deepEqual(smartPunctuationEdit('a---', ' ', { dashes: true }), { remove: 3, insert: '— ' });
  assert.equal(smartPunctuationEdit('a-', '-', { dashes: true }), null);
  assert.equal(smartPunctuationEdit('a--', 'b', {}), null);
  assert.equal(smartPunctuationEdit('a--', '-', { dashes: true }), null);
});

test('quote conversion stays disabled unless requested', () => {
  assert.equal(smartPunctuationEdit('x ', '"', {}), null);
  assert.equal(smartPunctuationEdit('x ', '"', { quotes: false, dashes: true }), null);
});

test('custom quote styles map opening and closing quotes for input and batch transforms', async () => {
  const { smartPunctuationTransform, SMART_QUOTES_STYLES } = await import('../src/smart-punctuation.js');
  const expected = {
    curly: ['“', '”', '‘', '’'],
    guillemet: ['«', '»', '‹', '›'],
    german: ['„', '“', '‚', '‘'],
    cjk: ['「', '」', '『', '』'],
    angle: ['《', '》', '〈', '〉']
  };
  assert.deepEqual(Object.keys(SMART_QUOTES_STYLES).sort(), Object.keys(expected).sort());
  for (const [style, [openDouble, closeDouble, openSingle, closeSingle]] of Object.entries(expected)) {
    assert.deepEqual(smartPunctuationEdit('', '"', { quotes: true, quotesStyle: style }), { remove: 0, insert: openDouble }, style);
    assert.deepEqual(smartPunctuationEdit('word', '"', { quotes: true, quotesStyle: style }), { remove: 0, insert: closeDouble }, style);
    assert.deepEqual(smartPunctuationEdit('', "'", { quotes: true, quotesStyle: style }), { remove: 0, insert: openSingle }, style);
    assert.deepEqual(smartPunctuationEdit('word', "'", { quotes: true, quotesStyle: style }), { remove: 0, insert: closeSingle }, style);
    assert.equal(
      smartPunctuationTransform('"a" \'b\'', { quotes: true, quotesStyle: style }),
      `${openDouble}a${closeDouble} ${openSingle}b${closeSingle}`,
      style
    );
  }
  assert.deepEqual(smartPunctuationEdit('', '"', { quotes: true }), { remove: 0, insert: '“' });
  assert.deepEqual(smartPunctuationEdit('', '"', { quotes: true, quotesStyle: 'unknown' }), { remove: 0, insert: '“' });
  assert.equal(smartPunctuationTransform('"x"', { quotes: true, quotesStyle: 'cjk' }, 'He wrote '), '「x」');
  assert.equal(smartPunctuationTransform('"x" -- y', { quotes: true, quotesStyle: 'german', dashes: true }), '„x“ – y');
});

test('batch transform converts pasted quotes with context and dash runs', async () => {
  const { smartPunctuationTransform } = await import('../src/smart-punctuation.js');
  assert.equal(smartPunctuationTransform('"hi" -- there', { quotes: true, dashes: true }), '“hi” – there');
  assert.equal(smartPunctuationTransform('a---b -- c', { dashes: true }), 'a—b – c');
  assert.equal(smartPunctuationTransform('"next"', { quotes: true }, 'He wrote '), '“next”');
  assert.equal(smartPunctuationTransform('"x"', { quotes: true }, 'word '), '“x”');
  assert.equal(smartPunctuationTransform('"x"', { quotes: true }, 'word'), '”x”');
  assert.equal(smartPunctuationTransform("don't -- stop", { quotes: true, dashes: true }), 'don’t – stop');
  assert.equal(smartPunctuationTransform('"x" -- y', {}), '"x" -- y');
  assert.equal(smartPunctuationTransform('"x" -- y', { quotes: true }), '“x” -- y');
});
