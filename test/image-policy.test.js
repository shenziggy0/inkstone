import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { autoUploadPolicy } = require('../electron/image-policy.cjs');
const { frontMatterScalar } = await import('../electron/front-matter.mjs');

const base = { imageInsertAction: 'upload', applyLocalImages: true, applyOnlineImages: false, autoUploadYaml: false, imageUploader: 'custom', imageUploadCommand: 'upload.sh' };

test('auto upload policy requires the upload action, the matching scope and an uploader', () => {
  assert.equal(autoUploadPolicy({ preferences: base }).upload, true);
  assert.equal(autoUploadPolicy({ preferences: { ...base, applyLocalImages: false } }).reason, 'scope');
  assert.equal(autoUploadPolicy({ preferences: { ...base, imageUploader: 'none' } }).reason, 'uploader');
  assert.equal(autoUploadPolicy({ preferences: { ...base, imageInsertAction: 'assets' } }).reason, 'action');
  // Online images use their own scope switch and never affect local inserts.
  assert.equal(autoUploadPolicy({ preferences: { ...base, applyOnlineImages: true }, local: false }).upload, true);
  assert.equal(autoUploadPolicy({ preferences: base, local: false }).reason, 'scope');
});

test('autoUploadYaml lets front matter opt in and override the uploader', () => {
  const doc = '---\ntypora-copy-images-to: upload\ntypora-image-uploader: picgo\n---\nbody\n';
  assert.equal(frontMatterScalar(doc, 'typora-copy-images-to'), 'upload');
  const policy = autoUploadPolicy({ preferences: { ...base, imageInsertAction: 'assets', autoUploadYaml: true }, content: doc });
  assert.equal(policy.upload, true);
  assert.equal(policy.config.imageUploader, 'picgo');
  assert.equal(autoUploadPolicy({ preferences: { ...base, imageInsertAction: 'assets', autoUploadYaml: false }, content: doc }).reason, 'action');
  const flagDoc = '---\ntypora-upload-image: true\n---\n';
  assert.equal(autoUploadPolicy({ preferences: { ...base, imageInsertAction: 'none', autoUploadYaml: true }, content: flagDoc }).upload, true);
});

test('frontMatterScalar only reads the leading YAML block, not a code fence', () => {
  assert.equal(frontMatterScalar('```\ntypora-copy-images-to: upload\n```\n', 'typora-copy-images-to'), null);
  assert.equal(frontMatterScalar('---\ntypora-copy-images-to: "upload"\n---\n', 'typora-copy-images-to'), 'upload');
});
