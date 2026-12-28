import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { canonicalEncoding, decodeWithEncoding, contentStatistics, ENCODING_LABELS } = require('../electron/encoding.cjs');

test('encoding labels cover the Typora reopen menu and accept common aliases', () => {
  for (const label of ['UTF-8', 'UTF-16 LE', 'UTF-16 BE', 'GB18030', 'GBK', 'Big5', 'Shift_JIS', 'ISO-8859-1', 'Windows-1252']) {
    assert.ok(ENCODING_LABELS.includes(label), `应支持 ${label}`);
  }
  assert.equal(canonicalEncoding('utf-16 le'), 'UTF-16 LE');
  assert.equal(canonicalEncoding('shift-jis'), 'Shift_JIS');
  assert.equal(canonicalEncoding('utf-8'), 'UTF-8');
  assert.equal(canonicalEncoding('unknown'), null);
});

test('decodeWithEncoding decodes real GBK and UTF-16 byte sequences', () => {
  const gbk = Buffer.from([0xC4, 0xE3, 0xBA, 0xC3, 0xA3, 0xAC, 0xCA, 0xC0, 0xBD, 0xE7]);
  assert.equal(decodeWithEncoding(gbk, 'GBK').text, '你好，世界');
  assert.equal(decodeWithEncoding(gbk, 'GBK').encoding, 'GBK');
  assert.equal(decodeWithEncoding(Buffer.from('你好', 'utf16le'), 'UTF-16 LE').text, '你好');
  const be = Buffer.from('你好', 'utf16le');
  for (let i = 0; i + 1 < be.length; i += 2) { const tmp = be[i]; be[i] = be[i + 1]; be[i + 1] = tmp; }
  assert.equal(decodeWithEncoding(be, 'UTF-16 BE').text, '你好');
  assert.equal(decodeWithEncoding(Buffer.from([0x41, 0x80]), 'Windows-1252').text, 'A€');
});

test('contentStatistics counts words, lines and paragraphs', () => {
  const stats = contentStatistics('第一段 hello\n\n第二段\n第三行');
  assert.equal(stats.paragraphs, 2);
  assert.equal(stats.lines, 4);
  assert.equal(stats.characters, '第一段 hello\n\n第二段\n第三行'.length);
  assert.ok(stats.words >= 4);
  assert.ok(stats.minutes >= 1);
});
