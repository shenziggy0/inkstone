import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { extractUploadedURL, shellQuote, uploadInvocation, uploadImageFile, uploadImages } = require('../electron/image-upload.cjs');

test('extractUploadedURL takes the last http(s) URL printed by the uploader', () => {
  assert.equal(extractUploadedURL('uploading...\nhttps://cdn.example.com/a.png\n'), 'https://cdn.example.com/a.png');
  assert.equal(extractUploadedURL('see http://first.example/x and https://second.example/y) done'), 'https://second.example/y');
  assert.equal(extractUploadedURL('no link here'), null);
  assert.equal(extractUploadedURL(''), null);
});

test('uploadInvocation requires a configured uploader and maps each mode', () => {
  assert.throws(() => uploadInvocation({ imageUploader: 'none' }, '/tmp/a.png'), /请先在偏好设置中选择图片上传服务/);
  assert.throws(() => uploadInvocation({ imageUploader: 'custom', imageUploadCommand: '  ' }, '/tmp/a.png'), /自定义上传命令/);
  assert.deepEqual(uploadInvocation({ imageUploader: 'picgo', picgoPath: '' }, '/tmp/a.png'), { command: 'picgo', args: ['upload', '/tmp/a.png'] });
  assert.deepEqual(uploadInvocation({ imageUploader: 'piclist', picgoPath: '/opt/piclist' }, '/tmp/a.png'), { command: '/opt/piclist', args: ['upload', '/tmp/a.png'] });
  const custom = uploadInvocation({ imageUploader: 'custom', imageUploadCommand: 'my-upload --file {file}' }, '/tmp/a b.png', 'darwin');
  assert.equal(custom.command, '/bin/sh');
  assert.deepEqual(custom.args, ['-c', "my-upload --file '/tmp/a b.png'"]);
  assert.equal(shellQuote("it's.png", 'darwin'), "'it'\\''s.png'");
});

test('PicGo-style uploader runs the configured executable and returns its URL', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-upload-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'fake-picgo.sh');
  await fs.writeFile(script, '#!/bin/sh\necho "uploading $2"\necho "https://cdn.example.com/$(basename "$2" | tr " " "-")"\n');
  await fs.chmod(script, 0o755);
  const image = path.join(dir, 'a b.png');
  await fs.writeFile(image, 'image');
  const url = await uploadImageFile({ imageUploader: 'picgo', picgoPath: script }, image);
  assert.equal(url, 'https://cdn.example.com/a-b.png');
});

test('custom upload command substitutes {file} and reads the printed URL', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-upload-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'custom-upload.sh');
  await fs.writeFile(script, '#!/bin/sh\necho "stored $1 at https://upload.example.org/abc.png"\n');
  await fs.chmod(script, 0o755);
  await fs.writeFile(path.join(dir, 'photo one.png'), 'image');
  const config = { imageUploader: 'custom', imageUploadCommand: `${script} {file}` };
  const url = await uploadImageFile(config, path.join(dir, 'photo one.png'));
  assert.equal(url, 'https://upload.example.org/abc.png');
});

test('uploadImages keeps going when one image fails and reports the failure', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-upload-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'fake-picgo.sh');
  await fs.writeFile(script, '#!/bin/sh\necho "https://cdn.example.com/$(basename "$2")"\n');
  await fs.chmod(script, 0o755);
  await fs.writeFile(path.join(dir, 'ok.png'), 'image');
  const config = { imageUploader: 'picgo', picgoPath: script };
  const result = await uploadImages(config, ['ok.png', 'missing.png'], async ref => {
    if (ref === 'missing.png') throw new Error('源文件不存在');
    return path.join(dir, ref);
  });
  assert.deepEqual(result.map, { 'ok.png': 'https://cdn.example.com/ok.png' });
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].ref, 'missing.png');
  assert.match(result.failures[0].message, /源文件不存在/);
});
