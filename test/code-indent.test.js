import test from 'node:test';
import assert from 'node:assert/strict';
import { reindentCodeLines, reindentFenceBody } from '../src/code-indent.js';

test('reindentCodeLines restores JavaScript brace nesting and ignores braces in strings', () => {
  const source = [
    'function demo() {',
    'const text = "} not a brace";',
    'if (ok) {',
    'return { a: 1 };',
    '}',
    '}'
  ].join('\n');
  assert.deepEqual(reindentCodeLines(source, 0, 6, { language: 'js', indentSize: 2 }), [
    'function demo() {',
    '  const text = "} not a brace";',
    '  if (ok) {',
    '    return { a: 1 };',
    '  }',
    '}'
  ]);
});

test('reindentCodeLines handles Python colon blocks including else and multiline blocks', () => {
  const source = [
    'def demo(items):',
    'total = 0',
    'for item in items:',
    'if item > 0:',
    'total += item',
    'else:',
    'total -= item',
    'return total'
  ].join('\n');
  const result = reindentCodeLines(source, 0, 8, { language: 'python', indentSize: 4 });
  assert.deepEqual(result, [
    'def demo(items):',
    '    total = 0',
    '    for item in items:',
    '        if item > 0:',
    '            total += item',
    '        else:',
    '            total -= item',
    '    return total'
  ]);
});

test('reindentCodeLines rewrites only the selected lines and keeps the block base indent', () => {
  const source = [
    '    {',
    'x: 1,',
    '    y: 2',
    '    }'
  ].join('\n');
  const result = reindentCodeLines(source, 1, 3, { language: 'json', indentSize: 2 });
  assert.deepEqual(result, [
    '    {',
    '      x: 1,',
    '      y: 2',
    '    }'
  ]);
});

test('reindentFenceBody re-indents the whole fence or only the selected line range', () => {
  const body = 'function a() {\nx\nif (ok) {\ny\n}\n}\n';
  assert.equal(
    reindentFenceBody(body, 0, 6, { language: 'js', indentSize: 2 }),
    'function a() {\n  x\n  if (ok) {\n    y\n  }\n}\n'
  );
  assert.equal(
    reindentFenceBody(body, 1, 2, { language: 'js', indentSize: 2 }),
    'function a() {\n  x\nif (ok) {\ny\n}\n}\n'
  );
  assert.equal(
    reindentFenceBody('def f():\n  return 1\n', 0, 2, { language: 'python', indentSize: 4 }),
    'def f():\n    return 1\n'
  );
  assert.equal(
    reindentFenceBody('def f():\nreturn 1\n', 0, 2, { language: 'python', indentSize: 4 }),
    'def f():\n    return 1\n'
  );
});
