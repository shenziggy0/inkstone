import test from 'node:test';
import assert from 'node:assert/strict';
import { WEBP_QUALITY, webpQualityFor } from '../src/image-quality.js';

test('image quality maps to increasing WebP encoder quality with a safe fallback', () => {
  assert.deepEqual(WEBP_QUALITY, { medium: 0.7, high: 0.85, best: 0.95 });
  assert.equal(webpQualityFor('medium'), 0.7);
  assert.equal(webpQualityFor('high'), 0.85);
  assert.equal(webpQualityFor('best'), 0.95);
  assert.equal(webpQualityFor(undefined), 0.85);
  assert.equal(webpQualityFor('unknown'), 0.85);
  assert.ok(webpQualityFor('medium') < webpQualityFor('high'));
  assert.ok(webpQualityFor('high') < webpQualityFor('best'));
});
