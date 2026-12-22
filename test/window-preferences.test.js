import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import postcss from 'postcss';
import { readThemeCSS } from '../electron/theme-css.cjs';
import { syncPdfSettings, titleBarMetrics } from '../src/window-preferences.js';

test('导出设置只同步 PDF 默认值与预设，两个窗口的写作偏好独立', () => {
  const before = { autoSave: false, uiMode: 'typora', theme: 'light', focus: false, lineWidth: 740, zoomLevel: -1 };
  const other = { autoSave: true, uiMode: 'workbench', theme: 'dark', focus: true, lineWidth: 860, zoomLevel: 1 };
  const local = { ...before };
  const pdfExport = { pageSize: 'a4', header: '合成稿' };
  const pdfPresets = [{ name: '自用', ...pdfExport }];
  syncPdfSettings(local, { ...other, pdfExport, pdfPresets });
  assert.deepEqual(local, { ...before, pdfExport, pdfPresets });
  syncPdfSettings(local, { ...other, pdfPresets: [] });
  syncPdfSettings(local, null);
  assert.deepEqual(local, { ...before, pdfExport, pdfPresets: [] });
});

test('标题栏在两种布局和七档缩放下按当前窗口比例避让原生控件', () => {
  const heights = { typora: 38, workbench: 64 };
  for (const ui of Object.keys(heights)) {
    for (let level = -3; level <= 3; level++) {
      const factor = 1.2 ** level;
      const metrics = titleBarMetrics({ heights, controlsWidth: 138, zoom: 2 }, ui, factor);
      assert.ok(metrics.height * factor >= heights[ui] - 1e-8);
      assert.ok(Math.abs(metrics.controls * factor - 138) < 1e-8);
      assert.ok(Math.abs(metrics.trafficLights * factor - 91) < 1e-8);
    }
  }
});

test('旧版深色 CSS 的根颜色不会被简洁写作内置调色板遮住', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-colors-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, 'night.css'), ':root { --color-ink: #eee; --color-paper: #333; }');
  const theme = postcss.parse(await readThemeCSS('night.css', dir));
  const palette = {};
  theme.walkRules(':root', rule => rule.walkDecls(d => { palette[d.prop] = d.value; }));
  assert.equal(palette['--color-ink'], '#eee');
  assert.equal(palette['--color-paper'], '#333');
  const writing = postcss.parse(await fs.readFile(new URL('../src/writing.css', import.meta.url), 'utf8'));
  writing.walkDecls(/^--color-(ink|paper)$/, d => {
    assert.match(d.parent.selector, /:not\(\[data-custom-theme\]\)/, '内置颜色不能覆盖自定义主题');
  });
});

test('旧主题未单独指定标题色时，阅读和编辑的标题不套用内置深色墨水', async () => {
  const workspace = postcss.parse(await fs.readFile(new URL('../src/workspace.css', import.meta.url), 'utf8'));
  const levels = new Set();
  workspace.walkRules(rule => {
    const headings = [...rule.selector.matchAll(/(?:\.prose h|\.cm-lv-h|\.cm-heading-)([1-3])/g)];
    if (!headings.length) return;
    rule.walkDecls('color', declaration => {
      if (declaration.value !== 'var(--color-title)') return;
      assert.match(rule.selector, /:not\(\[data-custom-theme\]\)/);
      headings.forEach(match => levels.add(match[1]));
    });
  });
  assert.deepEqual([...levels].sort(), ['1', '2', '3']);
});

test('六级标题在旧主题中跟随正文，内置主题保留次要文字颜色', async () => {
  const styles = postcss.parse(await fs.readFile(new URL('../src/styles.css', import.meta.url), 'utf8'));
  const checked = new Set();
  styles.walkDecls('color', decl => {
    const selector = decl.parent.selector;
    if (!/\.prose h6\b|\.cm-lv-h6\b/.test(selector)) return;
    assert.match(selector, /:not\(\[data-custom-theme\]\)/);
    assert.equal(decl.value, 'var(--color-muted)');
    checked.add(selector.includes('.cm-lv-h6') ? 'editing' : 'reading');
  });
  assert.equal(checked.size, 2);
});
