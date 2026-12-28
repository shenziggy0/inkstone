import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeZoomPercent, updateHtmlImageZoom, zoomImageMarkup, zoomImageInText } from '../src/image-zoom.js';

test('Markdown images become HTML img tags with a real zoom style', () => {
  assert.equal(
    zoomImageMarkup({ kind: 'markdown', src: 'assets/pic.png', alt: '图片' }, 50),
    '<img src="assets/pic.png" alt="图片" style="zoom:50%;" />'
  );
  assert.equal(normalizeZoomPercent('125'), 125);
  assert.equal(normalizeZoomPercent(0), 1);
});

test('updateHtmlImageZoom adds or updates zoom while keeping other style declarations', () => {
  assert.equal(
    updateHtmlImageZoom('<img src="a.png" alt="x" />', 75),
    '<img src="a.png" alt="x" style="zoom:75%;" />'
  );
  assert.equal(
    updateHtmlImageZoom('<img src="a.png" alt="x" style="width:10px;zoom:100%;" />', 50),
    '<img src="a.png" alt="x" style="width:10px;zoom:50%;" />'
  );
  assert.equal(
    updateHtmlImageZoom("<img src='a.png' alt='x'>", 200),
    "<img src='a.png' alt='x' style=\"zoom:200%;\">"
  );
});

test('zoomImageInText rewrites the image under the caret or matched by src', () => {
  const source = '# 图片\n\n![图片](assets/pic.png)\n';
  const start = source.indexOf('![');
  const edit = zoomImageInText(source, { start, end: start + '![图片](assets/pic.png)'.length, src: 'assets/pic.png', alt: '图片' }, 50);
  assert.ok(edit);
  assert.equal(edit.text, '# 图片\n\n<img src="assets/pic.png" alt="图片" style="zoom:50%;" />\n');
  assert.equal(edit.insert, '<img src="assets/pic.png" alt="图片" style="zoom:50%;" />');

  const bySrc = zoomImageInText(source, { src: 'assets/pic.png', alt: '图片' }, 150);
  assert.match(bySrc.text, /style="zoom:150%;"/);
});
