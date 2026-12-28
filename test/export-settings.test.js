import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  DEFAULT_PDF_EXPORT,
  PDF_TEXT_LIMIT,
  PNG_LIMITS,
  EXPORT_PROFILE_FORMATS,
  EXPORT_PROFILE_LIMIT,
  normalizePdfExport,
  normalizePdfPresets,
  normalizeExportProfile,
  normalizeExportProfiles,
  splitPandocArgs,
  expandCustomCommand,
  escapeHTML,
  pdfTemplateHTML,
  hasPagePlaceholder,
  buildPdfPrintOptions,
  pdfPageCSS,
  checkPngSize
} = require('../electron/export-settings.cjs');

test('PDF defaults preserve the existing printToPDF output', () => {
  assert.deepEqual(buildPdfPrintOptions(DEFAULT_PDF_EXPORT), {
    printBackground: true,
    preferCSSPageSize: true,
    generateDocumentOutline: true,
    generateTaggedPDF: true
  });
  assert.deepEqual(buildPdfPrintOptions(undefined), buildPdfPrintOptions(DEFAULT_PDF_EXPORT));
});

test('PDF options accept only whitelisted fields and sane values', () => {
  const normalized = normalizePdfExport({
    header: '  页眉\n\t第二行  ',
    footer: '页脚',
    pageNumbers: 'yes',
    pageSize: 'a4',
    landscape: 'true',
    margins: 'narrow',
    injected: 'ignored'
  });
  assert.equal(normalized.header, '页眉 第二行');
  assert.equal(normalized.footer, '页脚');
  assert.equal(normalized.pageNumbers, false);
  assert.equal(normalized.pageSize, 'A4');
  assert.equal(normalized.landscape, false);
  assert.equal(normalized.margins, 'narrow');
  assert.equal('injected' in normalized, false);
  const fallback = normalizePdfExport({ pageSize: 'exec', margins: 'javascript:', header: 7 }, { ...DEFAULT_PDF_EXPORT, header: '旧页眉', pageSize: 'Letter' });
  assert.equal(fallback.pageSize, 'Letter');
  assert.equal(fallback.margins, 'css');
  assert.equal(fallback.header, '旧页眉');
});

test('PDF header/footer text is escaped and only page placeholders become spans', () => {
  const html = pdfTemplateHTML('<b>&"</b> ${pageNo} / ${pageCount} ${totalPages} ${title} ${unknown}', 'footer');
  assert.match(html, /&lt;b&gt;&amp;&quot;&lt;\/b&gt;/);
  assert.match(html, /<span class="pageNumber"><\/span>/);
  assert.equal((html.match(/class="totalPages"/g) || []).length, 2);
  assert.match(html, /\$\{title\} \$\{unknown\}/, 'unknown placeholders stay literal');
  assert.ok(!html.includes('<b>'), 'no raw header markup survives');
  assert.ok(pdfTemplateHTML('x'.repeat(PDF_TEXT_LIMIT + 20)).length < PDF_TEXT_LIMIT + 300);
});

test('page number option appends a default only when no placeholder exists', () => {
  const appended = buildPdfPrintOptions({ pageNumbers: true, footer: '末页' });
  assert.equal(appended.displayHeaderFooter, true);
  assert.match(appended.footerTemplate, /末页 · <span class="pageNumber"><\/span> \/ <span class="totalPages"><\/span>/);
  const placeholder = buildPdfPrintOptions({ pageNumbers: true, footer: '第 ${pageNo} / ${pageCount} 页' });
  assert.match(placeholder.footerTemplate, /第 <span class="pageNumber"><\/span> \/ <span class="totalPages"><\/span> 页/);
  assert.ok(!placeholder.footerTemplate.includes('·'), 'a footer placeholder is not duplicated');
  const alias = buildPdfPrintOptions({ header: '${totalPages}' });
  assert.match(alias.headerTemplate, /<span class="totalPages"><\/span>/);
});

test('custom paper, margins and landscape become a generated @page override', () => {
  const letter = buildPdfPrintOptions({ pageSize: 'Letter', margins: 'narrow' });
  assert.deepEqual(letter, {
    printBackground: true,
    preferCSSPageSize: true,
    generateDocumentOutline: true,
    generateTaggedPDF: true
  }, 'the page box is expressed in CSS, not in printToPDF margins');
  const letterCSS = pdfPageCSS({ pageSize: 'Letter', margins: 'narrow' });
  assert.match(letterCSS, /^@page\{size:Letter;margin:/);
  assert.match(letterCSS, /margin:12\.7000mm 12\.7000mm 12\.7000mm 12\.7000mm\}/);
  assert.match(pdfPageCSS({ landscape: true }), /^@page\{size:A4 landscape;margin:20\.0000mm 18\.0000mm 20\.0000mm 18\.0000mm\}/);
  assert.match(pdfPageCSS({ margins: 'wide' }), /margin:38\.1000mm/);
  assert.equal(pdfPageCSS({}), null);
  const cssMargins = buildPdfPrintOptions({ header: 'H', margins: 'css' });
  assert.equal(cssMargins.displayHeaderFooter, true);
  assert.equal(cssMargins.margins, undefined, 'the document @page keeps the default margins');
  assert.equal(pdfPageCSS({ header: 'H', margins: 'css' }), null);
  assert.match(pdfPageCSS({ header: 'H', margins: 'narrow' }), /^@page\{margin:12\.7000mm/);
});

test('PDF presets are bounded, unique and normalized', () => {
  const presets = normalizePdfPresets([
    { name: ' 报告 ', header: 'A', pageSize: 'a5' },
    { name: '报告', footer: 'duplicate' },
    { name: '', header: 'unnamed' },
    { name: 'x'.repeat(80), footer: 'long' },
    { name: 'Bad', pageNumbers: 'yes', margins: 'wide' }
  ]);
  assert.equal(presets.length, 3);
  assert.deepEqual(presets[0], { name: '报告', ...normalizePdfExport({ header: 'A', pageSize: 'A5' }) });
  assert.equal(presets[1].name.length, 40);
  assert.equal(presets[2].margins, 'wide');
  assert.equal(presets[2].pageNumbers, false);
  assert.deepEqual(normalizePdfPresets('nope'), []);
});

test('PNG limit checks report dimensions before capture', () => {
  assert.deepEqual(checkPngSize(800, 1200, 2), { ok: true, width: 1600, height: 2400, ratio: 2, limits: PNG_LIMITS });
  assert.equal(checkPngSize(PNG_LIMITS.maxWidth + 1, 10, 1).reason, 'width');
  assert.equal(checkPngSize(10, PNG_LIMITS.maxHeight + 1, 1).reason, 'height');
  const pixels = checkPngSize(8_000, 10_000, 1);
  assert.equal(pixels.reason, 'pixels');
  assert.equal(checkPngSize(0, 10, 1).reason, 'invalid');
});

test('export HTML escape helper is shared by templates', () => {
  assert.equal(escapeHTML(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;');
  assert.equal(hasPagePlaceholder('${pageNo}'), true);
  assert.equal(hasPagePlaceholder('${pageNumber}'), false);
});

test('export profiles normalize fields, drop invalid entries and deduplicate id/name', () => {
  assert.deepEqual([...EXPORT_PROFILE_FORMATS], ['pdf', 'html', 'html-unstyled', 'png', 'docx', 'odt', 'epub', 'tex', 'rst', 'rtf', 'mediawiki', 'textile', 'opml', 'custom']);
  const normalized = normalizeExportProfile({
    id: 'p1',
    name: '  报告  ',
    format: 'html',
    theme: 'dark',
    pdf: { header: 'H', pageSize: 'a4', landscape: true },
    extraArgs: '--metadata title="A B"',
    customCommand: 'node tool.js\n\${outputPath}',
    appendHead: '<meta name="x">',
    appendBody: '<script>ok()</script>',
    afterExport: 'reveal',
    injected: 'drop'
  });
  assert.equal(normalized.id, 'p1');
  assert.equal(normalized.name, '报告');
  assert.equal(normalized.theme, 'dark');
  assert.equal(normalized.pdf.pageSize, 'A4');
  assert.equal(normalized.pdf.landscape, true);
  assert.equal(normalized.extraArgs, '--metadata title="A B"');
  assert.equal(normalized.customCommand, 'node tool.js ${outputPath}');
  assert.equal(normalized.appendHead, '<meta name="x">');
  assert.equal(normalized.afterExport, 'reveal');
  assert.equal('injected' in normalized, false);
  assert.equal(normalizeExportProfile({ id: 'p2', name: '默认', format: 'bogus', afterExport: 'bogus' }).format, 'pdf');
  assert.equal(normalizeExportProfile({ id: 'p2', name: '默认', format: 'bogus', afterExport: 'bogus' }).afterExport, 'inherit');
  assert.equal(normalizeExportProfile({ id: '', name: 'x' }), null);
  assert.equal(normalizeExportProfile({ id: 'x', name: '' }), null);
  assert.equal(normalizeExportProfile(null), null);

  const list = normalizeExportProfiles([
    { id: 'a', name: 'Alpha', format: 'html' },
    { id: 'A', name: 'Other', format: 'pdf' },
    { id: 'b', name: 'alpha', format: 'pdf' },
    { id: 'c', name: 'Beta', format: 'custom' },
    { id: 'c', name: 'Gamma', format: 'pdf' },
    { id: '', name: 'Invalid', format: 'pdf' }
  ]);
  assert.deepEqual(list.map(entry => entry.id), ['a', 'c']);
  assert.deepEqual(normalizeExportProfiles('nope'), []);
  const many = Array.from({ length: EXPORT_PROFILE_LIMIT + 5 }, (_, index) => ({ id: `p${index}`, name: `N${index}`, format: 'pdf' }));
  assert.equal(normalizeExportProfiles(many).length, EXPORT_PROFILE_LIMIT);
});

test('splitPandocArgs parses quotes safely and rejects control characters', () => {
  assert.deepEqual(splitPandocArgs(''), []);
  assert.deepEqual(splitPandocArgs(null), []);
  assert.deepEqual(
    splitPandocArgs('--metadata title="A B" --reference-doc=\'my file.docx\' --x=a\\ b --y="a\\"b"'),
    ['--metadata', 'title=A B', '--reference-doc=my file.docx', '--x=a b', '--y=a"b']
  );
  assert.deepEqual(splitPandocArgs('--toc\n  --number-sections\t--css=a.css'), ['--toc', '--number-sections', '--css=a.css']);
  assert.deepEqual(splitPandocArgs('--empty ""'), ['--empty', '']);
  assert.throws(() => splitPandocArgs('--title="open'), /引号未闭合/);
  assert.throws(() => splitPandocArgs('--bad=a\u0000b'), /控制字符/);
  assert.throws(() => splitPandocArgs('--bad=a\u0007b'), /控制字符/);
});

test('expandCustomCommand substitutes placeholders inside argv tokens without shell quoting', () => {
  assert.deepEqual(
    expandCustomCommand('node "C:\\tools\\export.js" "${currentPath}" "${outputPath}" --title "${title}"', {
      currentPath: '/docs/a b.md', outputPath: '/out/a.txt', title: 'A "quoted" title'
    }),
    ['node', 'C:\\tools\\export.js', '/docs/a b.md', '/out/a.txt', '--title', 'A "quoted" title']
  );
  assert.deepEqual(
    expandCustomCommand('runner ${unknown} ${title}', { title: 'Name', currentPath: '', outputPath: '' }),
    ['runner', '${unknown}', 'Name']
  );
  assert.throws(() => expandCustomCommand('', {}), /自定义导出命令为空/);
  assert.throws(() => expandCustomCommand('node script.js', { title: 'bad\0title' }), /无效字符/);
});
