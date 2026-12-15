import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', license: { fileName: 'THIRD-PARTY-NOTICES.md' } },
  plugins: [{
    // texmath has a fallback require('katex') in addition to our parser's
    // explicit engine. Keep both out of the renderer's static imports while
    // letting dynamic imports (including Mermaid's) load the real ESM build.
    name: 'lazy-texmath-engine',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === 'katex' && /\/(?:markdown-it-texmath\/texmath\.js|electron\/markdown-parser\.mjs)$/.test(importer)) {
        return fileURLToPath(new URL('./src/math-engine.js', import.meta.url));
      }
    }
  }]
});
