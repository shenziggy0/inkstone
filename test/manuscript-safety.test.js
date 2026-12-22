import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { parseFragment } from 'parse5';
import { EditorState } from '@codemirror/state';
import { history, undo, redo } from '@codemirror/commands';
import { getSearchQuery, setSearchQuery, openSearchPanel, replaceAll, replaceNext } from '@codemirror/search';
import { DocumentStore } from '../electron/store.cjs';
import { searchFolder } from '../electron/search.cjs';
import { documentSearch, DocumentSearchQuery } from '../src/document-find.js';
import { searchHitSelection } from '../src/editor.js';
import { applyEol, createEolContext, editableLine, toLf } from '../src/eol.js';
import { documentLines, liveBlock, blockReveal } from '../src/live-preview.js';
import { parser, prepareDocument, prepareSelectedMarkdown } from '../src/markdown.js';
import { alignSourceOffsets, scalarBoundary } from '../src/source-map.js';

async function manuscript(t, source, extensions = []) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-safety-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, '稿件');
  await fs.mkdir(dir);
  const file = path.join(dir, '合成样例.md');
  await fs.writeFile(file, source);
  const store = new DocumentStore(path.join(root, 'profile'));
  const doc = await store.open(file);
  const state = EditorState.create({ doc: toLf(doc.content), extensions });
  const verify = async (edited, expected) => {
    await store.update(doc.id, applyEol(edited.doc.toString(), createEolContext(doc.content)));
    await store.save(doc.id, undefined, { migrateAssets: true });
    assert.deepEqual(await fs.readFile(file), Buffer.from(expected));
    const reopened = await new DocumentStore(path.join(root, 'reopen')).open(file);
    assert.equal(reopened.content, expected);
  };
  return { state, file, dir, verify };
}

const textOf = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(textOf).join('');
const insertAt = (state, selection, text) => {
  const selected = state.update({ selection }).state;
  return selected.update(selected.replaceSelection(text)).state;
};

test('渲染链接后相同文字的插入只改正文，包括长地址、嵌套括号、图片及引用链接', async t => {
  for (const prefix of ['# [目录](note.md)', '[目录](note.md)', '## [**目录**](dir/note(v2).md "note")',
    '[目录](<' + 'a'.repeat(300) + '/note.md>)', '![note](note.md)', '[目录][note]', '[note](note.md)[目录](note.md)']) {
    const line = prefix + 'note';
    const source = line + '\r\n\r\n[note]: target.md\r\n';
    const { state, verify } = await manuscript(t, source);
    const visible = textOf(parseFragment(parser.render(source)).childNodes[0]);
    const map = alignSourceOffsets(visible, line, documentLines(source).references);
    assert.deepEqual(map.slice(-4), [0,1,2,3].map(i => prefix.length + i), prefix);
    await verify(insertAt(state, { anchor: map.at(-2) }, 'X'), source.replace('note\r', 'noXte\r'));
  }
});

test('代码和未解析的引用保持字面坐标', () => {
  for (const [source, visible] of [['[a][note]note', '[a][note]note'], ['`[a](note.md)`note', '[a](note.md)note']]) {
    const map = alignSourceOffsets(visible, source);
    assert.equal(map[visible.indexOf('note')], source.indexOf('note'));
    assert.equal(map.at(-1), source.length - 1);
  }
});

test('BOM 首行及后续行的磁盘、未保存内容、草稿搜索定位一致，替换后按字节核对', async t => {
  for (const source of ['# 岸边\r\n尾', '\uFEFF# 岸边\r\n尾', '\uFEFF# 😀岸边\n尾', '\uFEFF正文\r\n# 岸边']) {
    const { state, file, dir, verify } = await manuscript(t, source);
    let selection;
    for (const regex of [false, true]) {
      for (const options of [{}, { overrides: new Map([[file, state.doc.toString()]]) },
        { drafts: [{ documentId: 'draft', name: '草稿', content: source }] }]) {
        const result = await searchFolder(options.drafts ? null : dir, regex ? '(?<=# (?:😀)?)岸边' : '岸边', { ...options, regex });
        const hit = result.files[0].matches[0];
        const [start, end] = hit.ranges[0];
        assert.equal(hit.text.slice(start, end), '岸边');
        selection = searchHitSelection(state.doc, hit.line, hit.column, end - start);
        assert.equal(state.sliceDoc(selection.from, selection.to), '岸边');
      }
    }
    const anchored = await searchFolder(dir, '^#', { regex: true });
    assert.equal(anchored.files[0].matches[0].column, source.startsWith('\uFEFF#') ? 2 : 1);
    await verify(insertAt(state, selection, '山间'), source.replace('岸边', '山间'));
  }
});

test('BOM 后标题、粗体、任务框与跨行区间使用编辑器坐标', () => {
  const source = '\uFEFF## **岸边**';
  const state = EditorState.create({ doc: source });
  const heading = liveBlock(documentLines(source), 0, 1, new Set([0]));
  const first = heading.lines[0];
  assert.equal(source.slice(first.prefix.from, first.prefix.to), '## ');
  assert.equal(source.slice(first.styles[0].from, first.styles[0].to), '岸边');
  assert.equal(heading.length, state.doc.length);
  assert.equal(blockReveal(heading, [{ from: 4, to: 4 }]).prefixes.size, 0);
  assert.equal(blockReveal(heading, [{ from: 4, to: 4 }]).groups.size, 1);
  const start = editableLine(state.doc.line(1));
  assert.deepEqual(start, { from: 1, text: '## **岸边**' });
  const list = '\uFEFF- [x] 甲\n- [ ] **乙**';
  const block = liveBlock(documentLines(list), 0, 2, new Set([0, 1]));
  assert.equal(list[block.lines[0].prefix.checkOffset], 'x');
  assert.equal(block.lines[1].offset, list.indexOf('\n') + 1);
  assert.equal(block.lines[1].prefix.from, 0);
  assert.equal(list.slice(block.groups.at(-1).from, block.groups.at(-1).to), '**乙**');
});

test('可选捕获、未定义编号、字面 undefined 和换行的单次及全部替换', async t => {
  for (const [source, search, replace, expected] of [
    ['甲1 甲', '甲(\\d+)?', '乙$1', '乙1 乙'],
    ['甲1 甲', '甲(\\d+)?', '$$:$&:$1:$12:$3', '$:甲1:1:12:$3 $:甲::2:$3'],
    ['甲undefined 甲', '甲(undefined)?', '$1!', 'undefined! !'],
    ['甲\r乙\r丙', '乙(\\d+)?', '改$1', '甲\r改\r丙'],
    ['\uFEFF甲1\r\n乙\r\n甲\r\n乙', '甲(\\d+)?\\n乙', '丙$1\\n丁', '\uFEFF丙1\r\n丁\r\n丙\r\n丁']
  ]) {
    const { state, verify } = await manuscript(t, source);
    const query = new DocumentSearchQuery({ regexp: true, search, replace }).create();
    const matches = query.matchAll(state, 100);
    assert.ok(matches.length);
    const changes = matches.map(match => {
      const single = query.nextMatch(state, match.from, match.from);
      assert.equal(query.getReplacement(single), query.getReplacement(match));
      return { from: match.from, to: match.to, insert: query.getReplacement(match) };
    });
    const tr = state.update({ changes });
    assert.equal(tr.state.update({ changes: tr.changes.invert(state.doc) }).state.doc.toString(), state.doc.toString());
    await verify(tr.state, expected);
  }
});

test('CR 与 LF 之间清空文字，保存重开仍有空行和原 BOM', async t => {
  for (const bom of ['', '\uFEFF']) {
    const { state, verify } = await manuscript(t, bom + '甲\r乙\n丙');
    const from = state.doc.line(2).from;
    const edited = insertAt(state, { anchor: from, head: from + 1 }, '');
    const expected = bom + '甲\r\r\n丙';
    assert.equal(toLf(expected), edited.doc.toString());
    await verify(edited, expected);
  }
});

test('文件夹零宽匹配只移动光标，读盘、草稿与内存搜索都不拆分代理对', async t => {
  for (const bom of ['', '\uFEFF']) {
    const source = bom + '# 😀岸边\r\n尾';
    const { state, file, dir, verify } = await manuscript(t, source);
    const from = source.indexOf('😀');
    let selection;
    for (const options of [{}, { overrides: new Map([[file, state.doc.toString()]]) },
      { drafts: [{ documentId: 'draft', name: '草稿', content: source }] }]) {
      const result = await searchFolder(options.drafts ? null : dir, '(?=😀)', { regex: true, ...options });
      const hit = result.files[0].matches[0];
      assert.deepEqual(hit.ranges, [[2, 2]]);
      selection = searchHitSelection(state.doc, hit.line, hit.column, hit.ranges[0][1] - hit.ranges[0][0]);
      assert.ok(selection.empty);
      assert.equal(selection.from, from);
    }
    // A stale index in the middle of a pair must also be safe to edit.
    const inside = searchHitSelection(state.doc, 1, from + 2, 0);
    assert.equal(inside.from, from);
    assert.ok(inside.empty);
    const partial = searchHitSelection(state.doc, 1, from + 1, 1);
    assert.equal(state.sliceDoc(partial.from, partial.to), '😀');
    await verify(insertAt(state, selection, '新'), source.replace('😀', '新😀'));
  }
});

test('引用、HTML 与脚注只映射可见正文，重复文字插入保存后隐藏源码保持原样', async t => {
  const cases = [
    ['# [目录][note]', '> [note]: url.md'],
    ['# [目录][note]', '- [note]: url.md'],
    ['[甲](else.md) [乙][note]', '~~~md\n[note]: url.md\n~~~'],
    ['[甲](else.md) [乙][note]', '    [note]: url.md'],
    ['# <a href="note.md">note</a>'],
    ['# <img alt="note" src="note.png">'],
    ['<div data-title="note">note</div>'],
    ['# [甲](else.md)[^note]', '[^note]: 脚注'],
    ['正文[^note]', '[^note]: 脚注'],
    ['正文[^note]', '~~~\n[^note]: 脚注\n~~~'],
    ['[甲](note.md)<!--note-->'],
    ['普通<!--note-->'],
    ['`<!--note-->`'],
    ['[目录][ß]', '[ss]: url.md'],
    ['# [^a][乙](note.md)', '[^a]: 甲'],
    ['# [^a][^note]', '[^a]: 甲\n[^note]: 乙'],
    ['甲^[note]'],
    ['[甲](note.md) &#110;&#111;&#116;&#101;'],
    ['[^a]^[note][乙](note.md)<!--note-->', '[^a]: 甲']
  ];
  for (const [prefix, definition = ''] of cases) {
    const line = prefix + 'note';
    const source = (line + '\n\n' + definition + '\n').replaceAll('\n', '\r\n');
    const { state, verify } = await manuscript(t, source);
    const plan = prepareDocument(state.doc.toString(), 'temporary');
    const html = parser.renderer.render(plan.groups[0].tokens, parser.options, plan.env);
    const fragment = parseFragment(html);
    const visible = node => node.attrs?.some(a => a.name === 'class' && a.value === 'footnote-ref')
      ? '' : node.nodeName === '#text' ? node.value : (node.childNodes || []).map(visible).join('');
    const text = visible(fragment).split('\n')[0];
    assert.ok(text.endsWith('note'), prefix);
    const { references } = documentLines(source, plan.env);
    const positions = alignSourceOffsets(text, line, references);
    assert.equal(positions.at(-2), prefix.length + 2, prefix);
    await verify(insertAt(state, { anchor: positions.at(-2) }, 'X'), prefix + 'noXte' + source.slice(line.length));
  }
});

test('文内正则的查找、计数、高亮和替换使用同一个 BOM 后首行起点', async t => {
  const source = '\uFEFF# 岸边\r\n# 水面';
  const { state, verify } = await manuscript(t, source);
  const spec = new DocumentSearchQuery({ regexp: true, search: '^# ', replace: '## ' });
  const query = spec.create();
  const expected = [[1, 3], [6, 8]];
  const bounds = ({ from, to }) => [from, to];
  assert.deepEqual(Array.from(spec.getCursor(state), bounds), expected);
  assert.deepEqual(bounds(query.nextMatch(state, 0, 0)), expected[0]);
  assert.deepEqual(bounds(query.prevMatch(state, 6, 6)), expected[0]);
  const highlighted = [];
  query.highlight(state, 0, state.doc.length, (from, to) => highlighted.push([from, to]));
  assert.deepEqual(highlighted, expected);
  const matches = query.matchAll(state, 10);
  assert.deepEqual(matches.map(bounds), expected);
  const changes = matches.map(hit => ({ from: hit.from, to: hit.to, insert: query.getReplacement(hit) }));
  await verify(state.update({ changes }).state, '\uFEFF## 岸边\r\n## 水面');
});

test('生成表情和实体紧邻真实字符时，所有落点完整且只改可见后缀', async t => {
  for (const [prefix, suffix, cut] of [
    [':smile:', 'note😀', 2],
    ['[甲](note.md) :smile: ', '文字😀尾', 1],
    [':smile::cat:', 'note😄🐱', 2],
    [':woman_technologist:', 'note👩‍💻', 2],
    ['&#x1f600;&#110;', 'note😀', 2],
    [':+1:&#x1f44d;', '👍note', 2],
    ['😄:smile:', '😀😄note', 4],
    ['`:smile:` :smile:', 'note😀', 2]
  ]) {
    const heading = '# ' + prefix + suffix;
    const source = heading + '\r\n\r\n尾段';
    const { state, verify } = await manuscript(t, source);
    const visible = textOf(parseFragment(parser.render(source)).childNodes[0]);
    assert.ok(visible.endsWith(suffix));
    const map = alignSourceOffsets(visible, heading);
    assert.equal(map.length, visible.length);
    assert.ok(map.every(pos => scalarBoundary(heading, pos) === pos), heading);
    const anchor = map[visible.length - suffix.length + cut];
    assert.equal(anchor, 2 + prefix.length + cut, heading);
    const edited = insertAt(state, { anchor }, 'X');
    assert.ok(edited.doc.toString().isWellFormed());
    await verify(edited, source.slice(0, anchor) + 'X' + source.slice(anchor));
  }
});

test('文首空白零宽正则保留每个插入点，包括 BOM、连续空格与跨行位置', async t => {
  for (const bom of ['', '\uFEFF']) {
    const { state, verify } = await manuscript(t, bom + '  甲\r\n😀\t乙', [documentSearch, history()]);
    const spec = new DocumentSearchQuery({ regexp: true, search: '(?=\\s)', replace: 'X' });
    const expected = [0, 1, 3, 6].map(pos => [pos + bom.length, pos + bom.length]);
    const query = spec.create();
    const pair = match => [match.from, match.to];
    const marks = [];
    query.highlight(state, 0, state.doc.length, (from, to) => marks.push([from, to]));
    assert.deepEqual(marks, expected);
    assert.deepEqual(Array.from(spec.getCursor(state), pair), expected);
    assert.deepEqual(query.matchAll(state, 100).map(pair), expected);
    const target = commandTarget(state);
    target.dispatch({ effects: setSearchQuery.of(spec) });
    assert.ok(replaceAll(target));
    await verify(target.state, bom + 'X X 甲X\r\n😀X\t乙');
  }
});

// CodeMirror commands dispatch transactions directly into the real state.
function commandTarget(state) {
  const target = { state, dispatch: (...specs) => { target.state = target.state.update(...specs).state; } };
  return target;
}

test('正则面板重新打开并预填选区后，未再输入也能同时替换 BOM 首行和第二行', async t => {
  const source = '\uFEFF# 甲\r\n# 乙\r\n^# ';
  const { state, verify } = await manuscript(t, source, [history(), documentSearch]);
  const target = commandTarget(state);
  target.dispatch({ effects: setSearchQuery.of(new DocumentSearchQuery({ regexp: true, search: '旧查询' })) });
  target.dispatch({ selection: { anchor: state.doc.length - 3, head: state.doc.length } });
  assert.ok(openSearchPanel(target));
  const restored = getSearchQuery(target.state);
  assert.ok(restored instanceof DocumentSearchQuery);
  assert.equal(restored.search, '^# ');
  const bounds = hit => [hit.from, hit.to];
  const counted = Array.from(restored.getCursor(target.state), bounds);
  assert.deepEqual(counted, [[1, 3], [5, 7]]);
  assert.deepEqual(restored.create().matchAll(target.state, 100).map(bounds), counted);
  assert.ok(replaceAll(target));
  assert.ok(undo(target));
  assert.equal(target.state.doc.toString(), toLf(source));
  assert.ok(redo(target));
  await verify(target.state, '\uFEFF甲\r\n乙\r\n^# ');
});

test('原始 HTML 保留 Markdown 和表情短码原文，标签、属性、注释不抢占落点', async t => {
  for (const [before, after] of [
    ['<div>[甲](note.md)', '</div>'],
    ['<div>:smile:', '😀</div>'],
    ['\uFEFF<div data-key="note"><b>:smile:</b>[甲](note.md)', '😀</div>'],
    ['<pre>\n[甲](note.md)\n:smile:', '</pre>'],
    ['<div><!--note--><a href="note.md">note</a>&#110;&#111;&#116;&#101;', '</div>'],
    ['> <div>[甲](note.md)', '</div>'],
    ['- <div>:smile:', '😀</div>'],
    ['- [甲](note.md)\n- <div>:smile:', '😀</div>'],
    ['<div>\n[甲](note.md)\n\n# :smile:[甲](note.md)', '😀'],
    ['<span>[甲](note.md):smile:', '😀</span>']
  ]) {
    const source = before + 'note' + after;
    const disk = source.replaceAll('\n', '\r\n');
    const { state, verify } = await manuscript(t, disk);
    const plan = prepareDocument(source, 'html-safety');
    const html = parser.renderer.render(plan.tokens, parser.options, plan.env);
    const visible = textOf(parseFragment(html)).trim();
    const positions = alignSourceOffsets(visible, source, documentLines(source, plan.env).references);
    const start = visible.lastIndexOf('note');
    assert.ok(start >= 0);
    assert.deepEqual(positions.slice(start, start + 4), [0, 1, 2, 3].map(i => before.length + i), source);
    assert.ok(positions.every(n => n === scalarBoundary(source, n)));
    const edited = insertAt(state, { anchor: positions[start + 2] }, 'X');
    await verify(edited, (before + 'noXte' + after).replaceAll('\n', '\r\n'));
  }
});

test('零宽逐次替换按原命中顺序前进，兼容代理对、行首行尾、捕获组、BOM 和撤销', async t => {
  for (const [source, pattern, replacement, expected] of [
    ['甲😀乙😀', '(?=😀)', 'X', '甲X😀乙X😀'],
    ['😀😀😀', '(?=😀)', '🌊', '🌊😀🌊😀🌊😀'],
    ['# 甲\r\n# 乙', '^', 'X', 'X# 甲\r\nX# 乙'],
    ['甲\r\n乙', '$', 'X', '甲X\r\n乙X'],
    [' 甲 乙', '(?=\\s)', 'X', 'X 甲X 乙'],
    ['甲1 乙2', '(?=(\\d))', '<$1>', '甲<1>1 乙<2>2'],
    ['甲乙', '甲|(?=乙)', 'X', 'XX乙'],
    ['甲乙甲乙', '甲', 'X', 'X乙X乙']
  ]) {
    for (const bom of ['', '\uFEFF']) {
      const { state, verify } = await manuscript(t, bom + source, [history(), documentSearch]);
      const m = commandTarget(state);
      const spec = new DocumentSearchQuery({ search: pattern, replace: replacement, regexp: true });
      m.dispatch({ effects: setSearchQuery.of(spec) });
      const hits = spec.create().matchAll(state, 20);
      let edits = 0;
      for (let steps = 0; steps <= hits.length && edits < hits.length; steps++) {
        const old = m.state.doc;
        assert.ok(replaceNext(m));
        if (!old.eq(m.state.doc)) edits++;
      }
      assert.equal(edits, hits.length);
      assert.equal(m.state.doc.toString(), bom + toLf(expected), pattern);
      assert.ok(undo(m));
      assert.ok(redo(m));
      await verify(m.state, bom + expected);
    }
  }
});

test('零宽查找在两端循环，保留相邻非空命中和只读限制', () => {
  for (const [source, pattern] of [['甲😀乙😀', '(?=😀)'], ['\uFEFF😀😀', '(?=.)'], ['甲\n乙\n丙', '^'], ['甲\n乙', '$']]) {
    const spec = new DocumentSearchQuery({ search: pattern, regexp: true, replace: 'X' });
    const state = EditorState.create({ doc: source, extensions: [documentSearch, EditorState.readOnly.of(true)] });
    const query = spec.create();
    const positions = query.matchAll(state, 100).map(hit => hit.from);
    assert.ok(positions.length >= 2);
    for (const [i, pos] of positions.entries()) {
      const selected = state.update({ selection: { anchor: pos } }).state;
      assert.equal(query.nextMatch(selected, pos, pos).from, positions[(i + 1) % positions.length]);
      assert.equal(query.prevMatch(selected, pos, pos).from, positions.at(i - 1));
    }
    const target = commandTarget(state);
    target.dispatch({ effects: setSearchQuery.of(spec) });
    assert.equal(replaceNext(target), false);
    assert.equal(target.state.doc.toString(), source);
  }
  const adjacent = new DocumentSearchQuery({ search: '甲|(?=乙)', regexp: true }).create();
  const state = EditorState.create({ doc: '甲乙', selection: { anchor: 0, head: 1 } });
  assert.equal(adjacent.nextMatch(state, 1, 1).from, 1);
});

// Keep renderer-added newlines in this test. Trimming the result would mask
// shifts when a list item opens immediately before a multiline HTML block.
async function verifyHtmlInsertion(t, prefix, word, suffix, cut) {
  const block = prefix + word + suffix;
  const disk = value => value.replaceAll('\n', '\r\n') + '\r\n\r\n尾段';
  const { state, verify } = await manuscript(t, disk(block));
  const plan = prepareDocument(state.doc.toString(), 'html-boundaries');
  const group = plan.groups[0];
  assert.ok(group.tokens.some(token => token.type === 'html_block'), block);
  const html = parser.renderer.render(group.tokens, parser.options, plan.env);
  const visible = textOf(parseFragment(html));
  const start = visible.lastIndexOf(word);
  assert.ok(start >= 0, block);
  const map = alignSourceOffsets(visible, block, documentLines(state.doc.toString(), plan.env).references);
  assert.deepEqual(map.slice(start, start + word.length), Array.from({ length: word.length },
    (_, i) => scalarBoundary(block, prefix.length + i)), block);
  const anchor = map[start + cut];
  assert.equal(anchor, prefix.length + cut);
  const edited = insertAt(state, { anchor }, 'X');
  await verify(edited, disk(prefix + word.slice(0, cut) + 'X' + word.slice(cut) + suffix));
}

test('HTML 内部的相同标记不能命中外层列表、引用、缩进或 BOM', async t => {
  for (const [prefix, word, suffix] of [
    ['1. <div>', '1. note', '</div>'],
    ['- <div>', '- note', '</div>'],
    ['> <div>', '> note', '</div>'],
    ['- <div>', ' note', '</div>'],
    ['> <div>', ' note', '</div>'],
    ['> <div>\n> ', '> note', '\n> </div>'],
    ['\uFEFF> 1. <div>\n>    ', '1. note', '\n>    </div>'],
    ['1. <div>', '1. note', '\n   第二行\n   </div>'],
    ['1. <div>\n   第一行\n   ', '1. note', '\n   </div>'],
    ['- <div>\n\t', '- note', '\n\t</div>'],
    ['> > <section>\n> > ', '>> note😀', '\n> > </section>'],
    ['- <div>- note</div>\n- <div data-x="- note">', '- note', '</div>'],
    ['1. > <div><!--1. note--><b>', '1. note', '</b></div>']
  ]) await verifyHtmlInsertion(t, prefix, word, suffix, 1);
});

test('HTML 实体按解码器实际消耗的长度定位，不吞掉同名后缀', async t => {
  for (const [prefix, word, suffix] of [
    ['<div>&copy', 'copy', '</div>'],
    ['<div>&copy;', 'copy', '</div>'],
    ['<div>&#110&#111&#116&#101', 'note', '</div>'],
    ['<div>&#110;&#111;&#116;&#101;', 'note', '</div>'],
    ['<div>&#x6e&#x6f&#x74&#x65', 'note', '</div>'],
    ['> <div>\n> &copy&copy', 'copy', '\n> </div>'],
    ['- <pre>\n  &#110&#111&#116&#101', 'note', '</pre>'],
    ['<pre>&#10;&#110;', 'note', '</pre>'],
    ['<div>&#x1f600', 'note😀', '</div>'],
    ['<div>&NotEqualTilde;', 'NotEqualTilde', '</div>'],
    ['<div>&bogus;', 'bogus', '</div>'],
    ['<div title="copy">&copy', 'copy', '<!--copy--></div>']
  ]) await verifyHtmlInsertion(t, prefix, word, suffix, 2);
});

// The editor receives one widget for an entire list or quote. Verify both
// the original document tokens (absolute line numbers) and a standalone block.
function mixedBlock(state) {
  const source = state.doc.toString();
  const plan = prepareDocument(source, 'cross-item');
  const group = plan.groups.find(g => g.tokens.some(t => t.type === 'html_block'));
  const first = state.doc.line(group.start + 1).from;
  let end = group.end;
  while (end > group.start + 1 && !state.doc.line(end).text.trim()) end--;
  const raw = source.slice(first, state.doc.line(end).to);
  const tree = parseFragment(parser.renderer.render(group.tokens, parser.options, plan.env));
  const layout = new Set(['ul', 'ol', 'div', 'blockquote', 'section', 'table', 'thead', 'tbody', 'tr']);
  function visible(node) {
    if (node.attrs?.some(a => a.name === 'data-md-skip' || a.value === 'code-language')) return '';
    if (node.nodeName === '#text') {
      return layout.has(node.parentNode.tagName) && !node.value.trim() ? '' : node.value;
    }
    return node.childNodes.map(visible).join('');
  }
  const text = visible(tree);
  const refs = documentLines(source, plan.env).references;
  return { first, raw, text, refs, group };
}

test('混合列表的后项不能命中前项标记，三种换行下保存、撤销、重做并回读', async t => {
  for (const [left, word, right, cut] of [
    ['1. ![图](a.png)\n2. <div>', '1. 项目', '</div>', 1],
    ['- ![](a.png)\n- <div>', '- note', '</div>', 1],
    ['> ---\n> <div>', '> note', '</div>', 1],
    ['> - ![图](a.png)\n> - <div>', '> - note', '</div>', 3],
    ['- **甲**\n- <div>', '**乙**', '</div>', 1],
    ['+ ![图](a.png)\n\n+ <section>', '+ note', '</section>', 1],
    ['- ~~甲~~\n- <div>', '~~甲~~', '</div>', 1],
    ['- `甲`\n- <div>', '`乙`', '</div>', 1],
    ['- **重复**\n- <div>', '重复', '</div>', 1],
    ['> [!NOTE]\n> 前文\n> <div>', '> note', '</div>', 1],
    ['- [x] 完成\n- <div>', '[x] 完成', '</div>', 2],
    ['- | A | B |\n  |---|---|\n  |a|b|\n- <div>', 'A😀B', '</div>', 3],
    ['- ~~~js\n  甲\n  ~~~\n- <div>', '~~~甲', '</div>', 2]
  ]) {
    for (const [header, eol] of [['', '\n'], ['\uFEFF', '\r\n'], ['引言😀\n\n', '\r']]) {
      const source = header + left + word + right + '\n\n尾声';
      const disk = text => text.replaceAll('\n', eol);
      const { state, verify } = await manuscript(t, disk(source), [history()]);
      const { first, raw, text, refs, group } = mixedBlock(state);
      const target = text.lastIndexOf(word);
      assert.ok(target >= 0, source);
      const map = alignSourceOffsets(text, raw, refs, group);
      assert.deepEqual(map, alignSourceOffsets(text, raw, refs), source);
      const start = header.length + left.length;
      assert.deepEqual(map.slice(target, target + word.length).map(n => first + n),
        Array.from({ length: word.length }, (_, i) => scalarBoundary(source, start + i)), source);
      const m = commandTarget(state);
      m.dispatch({ selection: { anchor: first + map[target + cut] } });
      m.dispatch(m.state.replaceSelection('X'));
      const expected = disk(source.slice(0, start + cut) + 'X' + source.slice(start + cut));
      await verify(m.state, expected);
      assert.ok(undo(m));
      await verify(m.state, disk(source));
      assert.ok(redo(m));
      await verify(m.state, expected);
    }
  }
});

test('混合块内前项、后项和表格文字分别定位，空任务框不占用后项文字', () => {
  for (const [source, word] of [
    ['- **相同**\n- <div>相同</div>', '相同'],
    ['> 前文\n> <div>前文</div>', '前文'],
    ['- | 甲 | 乙 |\n  |---|---|\n  |a|b|\n- <div>甲乙</div>', '甲'],
    ['- | 甲 | 乙 |\n  |---|---|\n  |a|b|\n- <div>甲乙</div>', '乙']
  ]) {
    const { raw, text, refs, group } = mixedBlock(EditorState.create({ doc: source }));
    const map = alignSourceOffsets(text, raw, refs, group);
    assert.equal(map[text.indexOf(word)], source.indexOf(word));
    assert.equal(map[text.lastIndexOf(word)], source.lastIndexOf(word));
  }
  const source = '1. [x]\n2. <div>[x] note</div>';
  const { raw, refs, group } = mixedBlock(EditorState.create({ doc: source }));
  // finalizeHTML renders a bare task as an input with no text.
  const map = alignSourceOffsets('[x] note', raw, refs, group);
  assert.equal(map[0], source.lastIndexOf('[x]'));
});

test('引用提示的正文定位不会改变选区导出使用的原始行号', () => {
  const source = '> [!NOTE]\n> 说明\n> <div>说明</div>';
  const { raw, text, refs, group } = mixedBlock(EditorState.create({ doc: source }));
  const map = alignSourceOffsets(text, raw, refs, group);
  const from = source.indexOf('说明');
  assert.equal(map[text.indexOf('说明')], from);
  assert.equal(map[text.lastIndexOf('说明')], source.lastIndexOf('说明'));
  const selected = prepareSelectedMarkdown(source, { from, to: from + 2 });
  assert.deepEqual(selected.tokens.filter(t => t.type === 'inline').map(t => t.content), ['说明']);
});
