import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parser, setRenderPreferences, RENDER_PREFERENCE_DEFAULTS } from '../src/markdown.js';
import { ensureMathEngine } from '../src/math-engine.js';

const require = createRequire(import.meta.url);
const { readThemeCSS } = require('../electron/theme-css.cjs');
const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

await ensureMathEngine();

function render(source) {
  const env = {};
  const tokens = parser.parse(source, env);
  return parser.renderer.render(tokens, parser.options, env);
}

test.afterEach(() => setRenderPreferences(RENDER_PREFERENCE_DEFAULTS));

test('highlight, subscript and superscript switches disable only their own syntax', () => {
  const source = '==x== H~2~O X^2^';
  assert.match(render(source), /<mark>x<\/mark>/);
  assert.equal(setRenderPreferences({ highlight: false, subscript: false, superscript: false }), true);
  const off = render(source);
  assert.doesNotMatch(off, /<mark>|<sub>|<sup>/);
  assert.match(off, /==x== H~2~O X\^2\^/);
  assert.equal(setRenderPreferences({ highlight: true, subscript: true, superscript: true }), true);
  assert.match(render(source), /<mark>x<\/mark> H<sub>2<\/sub>O X<sup>2<\/sup>/);
});

test('inline math switch leaves block math intact', () => {
  assert.match(render('$a$'), /class="katex"/);
  setRenderPreferences({ inlineMath: false });
  assert.doesNotMatch(render('$a$'), /class="katex"/);
  assert.match(render('$a$'), /\$a\$/);
  assert.match(render('$$\na\n$$'), /katex-display/);
  setRenderPreferences({ inlineMath: true });
  assert.match(render('$a$'), /class="katex"/);
});

test('alert, diagram, autolink and single-line-break switches change the rendered output', () => {
  assert.match(render('> [!NOTE]\n> 警示内容\n'), /class="alert alert-note"/);
  setRenderPreferences({ alertBlock: false });
  assert.doesNotMatch(render('> [!NOTE]\n> 警示内容\n'), /class="alert alert-note"/);

  assert.match(render('```mermaid\nflowchart LR\nA-->B\n```'), /class="mermaid"/);
  setRenderPreferences({ diagrams: false });
  const fallback = render('```mermaid\nflowchart LR\nA-->B\n```');
  assert.doesNotMatch(fallback, /class="mermaid"/);
  assert.match(fallback, /class="code-block"/);

  assert.match(render('https://example.com\na'), /<a href="https:\/\/example\.com"/);
  setRenderPreferences({ autoLinks: false, preserveSingleLineBreak: false });
  const plain = render('https://example.com\na');
  assert.doesNotMatch(plain, /href="https:\/\/example\.com"/);
  assert.doesNotMatch(plain, /<br>/);
});

test('smart punctuation renders only when set to render', () => {
  const source = 'He said "hi" -- ok';
  assert.doesNotMatch(render(source), /“hi”/);
  setRenderPreferences({ smartPunctuation: 'render' });
  const html = render(source);
  assert.match(html, /“hi”/);
  assert.match(html, /– ok/);
});

test('invalid preferences are ignored and unchanged value sets report false', () => {
  assert.equal(setRenderPreferences({ highlight: 'no', smartPunctuation: 'sometimes' }), false);
  assert.equal(setRenderPreferences({ highlight: false }), true);
  assert.equal(setRenderPreferences({ highlight: false }), false);
});

test('code line numbers wrap highlighted lines while keeping syntax spans balanced', () => {
  const source = '```js\nconst a = 1;\nconst b = 2;\n```';
  const plain = render(source);
  assert.doesNotMatch(plain, /class="code-line"/);
  setRenderPreferences({ codeLineNumbers: true });
  const numbered = render(source);
  assert.equal((numbered.match(/class="code-line"/g) || []).length, 2);
  assert.match(numbered, /<span class="code-line">/);
  assert.match(numbered, /const/);
  // Every line must be balanced on its own: no span opened in one line may
  // close inside another.
  const code = numbered.match(/<code class="hljs">([\s\S]*)<\/code>/)[1];
  for (const part of code.split('\n')) {
    assert.match(part, /^<span class="code-line">[\s\S]*<\/span>$/);
    const inner = part.slice('<span class="code-line">'.length, -'</span>'.length);
    assert.equal((inner.match(/<span\b/g) || []).length, (inner.match(/<\/span>/g) || []).length, `unbalanced spans in ${inner}`);
  }
});

test('math delimiter and code fence switches keep dollar math and toggle brackets and fences', () => {
  const bracketInline = '\\(x\\)';
  const bracketBlock = '\\[x\\]';
  assert.match(render(bracketInline), /class="katex"/);
  assert.match(render(bracketBlock), /class="katex-display"/);
  setRenderPreferences({ mathBrackets: false });
  assert.doesNotMatch(render(bracketInline), /class="katex"/);
  assert.doesNotMatch(render(bracketBlock), /class="katex/);
  assert.match(render('$x$'), /class="katex"/, 'dollar inline math stays independent');
  assert.match(render('$$\nx\n$$'), /katex-display/, 'dollar block math stays independent');
  setRenderPreferences({ mathBrackets: true });
  assert.match(render(bracketInline), /class="katex"/);

  const fence = '```math\na^2 + b^2\n```';
  assert.match(render(fence), /<pre class="math-block">/);
  assert.match(render(fence), /katex/);
  setRenderPreferences({ mathCodeBlock: false });
  assert.doesNotMatch(render(fence), /math-block/);
  assert.match(render(fence), /code-block/);
  setRenderPreferences({ mathCodeBlock: true });
});

test('remapPunctuation recognizes unicode punctuation as Markdown syntax', () => {
  assert.doesNotMatch(render('》引用\n下一行'), /<blockquote>/);
  assert.match(render('》引用'), /》引用/);
  assert.doesNotMatch(render('[链接](src ’title’)'), /<a\b[^>]*>链接/);
  setRenderPreferences({ remapPunctuation: true });
  assert.match(render('》引用'), /<blockquote>/);
  const link = render('[链接](src ’title’)');
  assert.match(link, /<a\b[^>]*href="src"/);
  assert.match(link, /title="title"/);
  assert.match(render('“quoted”'), /&quot;quoted&quot;/);
  assert.match(render('———'), /<hr>/);
  // Full-width Markdown syntax symbols map 1:1 as well.
  assert.match(render('＃ 标题'), /<h1[^>]*>标题<\/h1>/);
  assert.match(render('＊斜体＊'), /<em>斜体<\/em>/);
  assert.match(render('｀代码｀'), /<code>代码<\/code>/);
  assert.match(render('～～删除～～'), /<s>删除<\/s>/);
  assert.match(render('［链接］（https://example.com）'), /<a href="https:\/\/example\.com"[^>]*>链接<\/a>/);
  assert.match(render('｜ 甲 ｜ 乙 ｜\n｜ --- ｜ --- ｜\n｜ 1 ｜ 2 ｜'), /<table>/);
  setRenderPreferences({ remapPunctuation: false });
  assert.doesNotMatch(render('》引用'), /<blockquote>/);
  assert.doesNotMatch(render('＃ 标题'), /<h1/);
});

test('legacy inline math parsing accepts looser dollar spans than the default', () => {
  // Default (Pandoc-like): no whitespace next to delimiters, no digit after close.
  assert.doesNotMatch(render('$ a $'), /class="katex"/);
  assert.doesNotMatch(render('$x $'), /class="katex"/);
  assert.doesNotMatch(render('$x$5'), /class="katex"/);
  assert.doesNotMatch(render('price $5 and $10'), /class="katex"/);
  assert.match(render('$x$'), /class="katex"/);
  setRenderPreferences({ mathLegacyInline: true });
  assert.match(render('$ a $'), /class="katex"/);
  assert.match(render('$x $'), /class="katex"/);
  assert.match(render('$x$5'), /class="katex"/);
  assert.match(render('price $5 and $10'), /class="katex"/);
  // Escaped dollar and double-dollar display math remain unaffected.
  assert.doesNotMatch(render('\\$x$'), /class="katex"/);
  assert.match(render('$$\\nx\n$$'), /katex-display/);
  setRenderPreferences({ mathLegacyInline: false });
  assert.doesNotMatch(render('$ a $'), /class="katex"/);
});

test('physics macros render a broad set of common commands when enabled', () => {
  const samples = [
    '\\abs{x}', '\\absolutevalue{x}', '\\norm{y}', '\\order{n^2}', '\\eval{x}_0',
    '\\comm{A}{B}', '\\commutator{A}{B}', '\\anticomm{A}{B}', '\\anticommutator{A}{B}', '\\pb{p}{q}',
    '\\dd{x}', '\\dv{f}{x}', '\\pdv{f}{x}', '\\grad', '\\curl \\vec{F}',
    '\\laplacian', '\\vb{a}', '\\va{a}', '\\vu{a}', '\\expval{x}',
    '\\expectationvalue{x}', '\\var{x}', '\\variance{x}', '\\std{x}', '\\matrixel{n}{A}{m}',
    '\\braket{a}{b}', '\\bra{a}', '\\ket{b}', '\\ketbra{a}{b}', '\\tr(A)',
    '\\rank(A)', '\\erf(x)', '\\pv', '\\Re z', '\\Im z'
  ];
  setRenderPreferences({ mathPhysics: true });
  for (const sample of samples) {
    const html = render(`$${sample}$`);
    assert.match(html, /class="katex"/, sample);
    assert.doesNotMatch(html, /mathcolor="#cc0000"/, `${sample} rendered an error`);
  }
  const absHtml = render('$\\abs{x}$');
  assert.match(absHtml, /∣<\/span><span class="mord mathnormal">x<\/span>/);
  assert.match(render('$\\norm{y}$'), /∥/);
  // With physics disabled the same macro is unknown to KaTeX and reports an error.
  setRenderPreferences({ mathPhysics: false });
  assert.match(render('$\\abs{x}$'), /mathcolor="#cc0000"/);
});

test('physics advanced syntax works in inline, block and math fences only when enabled', () => {
  const advanced = ['\\qty(x+1)', '\\pdv[2]{f}{x}', '\\pmqty{1 & 0 \\\\ 0 & 1}', '\\mel{a}{H}{b}'];
  setRenderPreferences({ mathPhysics: true });
  for (const sample of advanced) {
    const inline = render(`$${sample}$`);
    assert.match(inline, /class="katex"/, sample);
    assert.doesNotMatch(inline, /mathcolor="#cc0000"/, `${sample} rendered an error`);
    const block = render(`$$\n${sample}\n$$`);
    assert.match(block, /katex-display/, sample);
    assert.doesNotMatch(block, /mathcolor="#cc0000"/, `${sample} block rendered an error`);
    const fence = render(`\`\`\`math\n${sample}\n\`\`\``);
    assert.match(fence, /<pre class="math-block">/, sample);
    assert.doesNotMatch(fence, /mathcolor="#cc0000"|math-error/, `${sample} fence rendered an error`);
  }
  setRenderPreferences({ mathPhysics: false });
  assert.match(render('$\\qty(x+1)$'), /mathcolor="#cc0000"/);
  assert.match(render('\u0060\u0060\u0060math\n\\qty(x+1)\n\u0060\u0060\u0060'), /mathcolor="#cc0000"/);
});

test('visible breaks add a chrome marker only in the editor, not in exports', () => {
  setRenderPreferences({ visibleBreak: true });
  const env = {};
  const tokens = parser.parse('a\nb', env);
  const editorHtml = parser.renderer.render(tokens, parser.options, env);
  assert.match(editorHtml, /class="visible-break"[^>]*>&lt;br\/&gt;<\/span><br>/);
  const exportEnv = { chrome: false };
  const exportTokens = parser.parse('a\nb', exportEnv);
  const exportHtml = parser.renderer.render(exportTokens, parser.options, exportEnv);
  assert.doesNotMatch(exportHtml, /visible-break/);
  setRenderPreferences({ visibleBreak: false });
});

test('bundled original themes load through the local-only theme reader without third-party assets', async () => {
  const themes = path.join(projectRoot, 'electron', 'themes');
  for (const name of ['github', 'gothic', 'newsprint', 'night', 'pixyll', 'whitey']) {
    const source = await fs.readFile(path.join(themes, `${name}.css`), 'utf8');
    assert.ok(source.length > 500, `${name} theme should not be empty`);
    assert.match(source, /^\/\* Inkstone built-in theme: [A-Z][a-z]+ \(original stylesheet\) \*\//, `${name} theme keeps its original header`);
    assert.doesNotMatch(source, /https?:\/\//, `${name} theme must not reference remote URLs`);
    assert.doesNotMatch(source, /@font-face|url\(/i, `${name} theme must not declare or embed font assets`);
    assert.doesNotMatch(source, /@import|@include-when-export/i, `${name} theme must be self-contained`);
    assert.doesNotMatch(source, /#typora-|\.typora-|cm-s-typora|\.mac-seamless-mode/, `${name} theme must not use Typora private selectors`);
    const css = await readThemeCSS(`${name}.css`, themes);
    assert.ok(css.length > 500, `${name} theme should not be empty after loading`);
    assert.match(css, /#write/, `${name} theme should address the document column`);
    assert.doesNotMatch(css, /https?:\/\/|@font-face|url\(/i, `${name} loaded theme must stay local`);
    assert.doesNotMatch(css, /#typora-|\.typora-|cm-s-typora/, `${name} loaded theme must not expose Typora private selectors`);
  }
});
