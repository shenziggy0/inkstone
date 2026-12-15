import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { EditorState } from '@codemirror/state';
import { history, undo } from '@codemirror/commands';
import assistant from '../electron/assistant.cjs';
import store from '../electron/store.cjs';

const { endpointFor, readProfile, saveProfile, requestBody, readAnswer } = assistant;

test('助手默认关闭，保存仅写独立配置，旧窗口无法覆盖新配置', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-assistant-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'assistant.json');
  const initial = await readProfile(file);
  assert.equal(initial.enabled, false);
  assert.deepEqual(await fs.readdir(root), []);
  const input = { ...initial, enabled: true, model: 'qwen3:0.6b', text: '这段选文不能持久化', token: '' };
  const saved = await saveProfile(file, input);
  assert.equal(saved.hasToken, false);
  assert.equal(saved.enabled, true);
  assert.equal('token' in saved, false);
  assert.equal('encryptedToken' in saved, false);
  assert.equal((await readProfile(file)).revision, saved.revision);
  assert.ok(!(await fs.readFile(file, 'utf8')).includes(input.text));
  await assert.rejects(saveProfile(file, input), /其他窗口/);
  await assert.rejects(saveProfile(file, { ...saved, model: ' ' }), /模型名称/);
  await assert.rejects(saveProfile(file, { ...saved, token: '非法密钥\r\nheader' }), /密钥格式/);
  assert.equal((await saveProfile(file, { ...saved, enabled: false })).enabled, false);
  await fs.writeFile(file, '{');
  await assert.rejects(readProfile(file), /损坏/);
});

test('本机仅允许回环地址，远程要求 HTTPS，拒绝网址中夹带密钥', () => {
  for (const endpoint of ['http://127.0.0.1:11434', 'http://localhost:8080', 'http://[::1]:1234']) {
    assert.equal(endpointFor(endpoint, 'local'), endpoint + '/v1');
    assert.equal(endpointFor(endpoint + '/v1/chat/completions/', 'local'), endpoint + '/v1');
  }
  assert.equal(endpointFor('https://api.openai.com/v1/', 'openai'), 'https://api.openai.com/v1');
  assert.equal(endpointFor('https://example.org/ai/v2/', 'openai'), 'https://example.org/ai/v2');
  for (const value of ['https://localhost.example.org', 'http://192.168.1.2', 'https://127.0.0.1.example.org']) {
    assert.throws(() => endpointFor(value, 'local'), /本地模型/);
  }
  for (const value of ['http://example.org', 'file:///tmp', 'https://a:b@example.org', 'https://example.org?key=test',
    'https://example.org/#abc', 'https://example.org/\\path', 'http://', 'https://127.0.0.1@other.example.org']) {
    assert.throws(() => endpointFor(value, 'openai'));
  }
});

test('真实文档的 CRLF 与 emoji 选区仅发送所选内容和指定任务', () => {
  const docs = new store.DocumentStore(os.tmpdir());
  const prefix = '第一行私密内容。\n';
  const text = '午后，⛵ 出港。\n\n海面很蓝。🌊';
  const content = (prefix + text + '\n尾注不能发送').replaceAll('\n', '\r\n');
  const record = docs.create(content, null, { name: '私人日记.md' });
  const doc = docs.get(record.id);
  const request = { from: prefix.length, to: prefix.length + text.length, text, task: 'polish' };
  for (const task of ['polish', 'shorten', 'expand', 'correct', 'translate', 'custom']) {
    const body = requestBody(doc, { ...request, task, prompt: '英文', file: '私密路径' }, 'qwen');
    assert.deepEqual(Object.keys(body).sort(), ['messages', 'model', 'stream']);
    assert.equal(body.model, 'qwen');
    assert.deepEqual(body.messages[1], { role: 'user', content: text });
    assert.equal(body.messages.length, 2);
    assert.equal(body.messages[0].content.includes('英文'), ['translate', 'custom'].includes(task));
    assert.doesNotMatch(JSON.stringify(body), /私密|尾注|日记/);
  }
  for (const patch of [{ from: -1 }, { from: request.from + 1 }, { to: 10000 }, { text: '其他文字' },
    { text: '空'.repeat(12001) }, { task: 'unknown' }, { task: 'custom', prompt: ' ' }, { task: 'translate' }]) {
    assert.throws(() => requestBody(doc, { ...request, ...patch }, 'qwen'));
  }
});

test('回复仅取正文，隐藏远端错误详情并拒绝截断、过大或回显密钥的内容', async () => {
  const response = (content, finish_reason = 'stop') => Response.json({ choices: [{ message: { content }, finish_reason }] });
  const text = '第一段。\r\n\r\n第二段。';
  assert.equal(await readAnswer(response(text)), text.replaceAll('\r', ''));
  await assert.rejects(readAnswer(response(text, 'length')), /截断/);
  await assert.rejects(readAnswer(response('泄露内容 temporary-key'), 'temporary-key'), /没有收到/);
  await assert.rejects(readAnswer(response(' ')), /没有收到/);
  await assert.rejects(readAnswer(new Response('不应展示正文')), /有效/);
  await assert.rejects(readAnswer(new Response('x'.repeat(1048577))), /过长/);
  for (const status of [401, 403, 404, 429, 500]) {
    await assert.rejects(readAnswer(new Response('敏感信息', { status })), error => !error.message.includes('敏感信息'));
  }
});

test('逐段接受保留未选内容、缩进和空行，一次撤销所有建议。段数变化时整体对比', async t => {
  const vite = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true }
  });
  t.after(() => vite.close());
  const { compareParagraphs } = await vite.ssrLoadModule('/src/assistant.js');
  const prefix = '选区前🌊\n';
  const text = '  第一段  \n \n 第二段\n\n\n第三段\n';
  const source = prefix + text + '选区后';
  const { changes, grouped } = compareParagraphs(text, '甲\n\n乙\n\n丙', prefix.length);
  assert.equal(grouped, false);
  assert.equal(changes.length, 3);
  const edits = changes.filter(change => change.number !== 2);
  const initial = EditorState.create({ doc: source, extensions: [history()] });
  const state = initial.update({ changes: edits }).state;
  assert.equal(state.doc.toString(), prefix + '  甲  \n \n 第二段\n\n\n丙\n选区后');
  let restored;
  assert.equal(undo({ state, dispatch: transaction => { restored = transaction.state; } }), true);
  assert.equal(restored.doc.toString(), source);
  assert.deepEqual(compareParagraphs(text, text).changes, []);
  const merged = compareParagraphs(text, '一整段', prefix.length);
  assert.equal(merged.grouped, true);
  assert.equal(merged.changes.length, 1);
  assert.equal(initial.update({ changes: merged.changes }).state.doc.toString(), prefix + '  一整段\n选区后');
});
