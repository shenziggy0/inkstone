import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { globToRegExp, validatePattern, compileFileFilter } = require('../electron/glob.cjs');

test('glob patterns handle basename matching, ** and braces', () => {
  assert.ok(globToRegExp('*.csv').test('data.csv'));
  assert.ok(globToRegExp('*.csv').test('nested/data.csv'));
  assert.ok(!globToRegExp('*.csv').test('data.csv.bak'));
  assert.ok(globToRegExp('**/draft-*.md').test('draft-1.md'));
  assert.ok(globToRegExp('**/draft-*.md').test('a/b/draft-1.md'));
  assert.ok(!globToRegExp('**/draft-*.md').test('a/draft-1.txt'));
  assert.ok(globToRegExp('*.{md,txt}').test('note.txt'));
  assert.equal(globToRegExp('file?.md').test('file1.md'), true);
  assert.equal(globToRegExp('file?.md').test('file12.md'), false);
});

test('custom file filter keeps supported files, adds matches and applies excluses', () => {
  const filter = compileFileFilter(['*.csv', '!**/draft-*.md', '*.png']);
  assert.equal(filter('notes.md'), true);
  assert.equal(filter('draft.md'), true);
  assert.equal(filter('draft-1.md'), false);
  assert.equal(filter('sub/draft-2.md'), false);
  assert.equal(filter('data.csv'), true);
  assert.equal(filter('sub/data.csv'), true);
  assert.equal(filter('pic.png'), true);
  assert.equal(filter('script.js'), false);
  assert.equal(compileFileFilter([])('a.txt'), true);
  assert.equal(compileFileFilter([])('a.png'), false);
});

test('validatePattern reports empty, overlong and unbalanced bracket patterns', () => {
  assert.equal(validatePattern('*.csv').ok, true);
  assert.equal(validatePattern('').ok, false);
  assert.equal(validatePattern('!').ok, false);
  assert.equal(validatePattern('x'.repeat(201)).ok, false);
  assert.equal(validatePattern('[abc').ok, false);
});
