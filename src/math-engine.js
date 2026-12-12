// KaTeX is only needed once a formula is rendered. The editor can paint
// escaped source first, while clipboard and export must wait for the engine.
let pending;
export let mathEngine;
const listeners = new Set();

export function onMathLoaded(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function ensureMathEngine() {
  return pending ??= Promise.all([
    import('katex'),
    typeof document !== 'undefined' && import('katex/dist/katex.min.css')
  ]).then(([module]) => {
    mathEngine = module.default;
    for (const listener of listeners) listener();
    return mathEngine;
  }).catch(error => {
    pending = null;
    throw error;
  });
}

// Shared texmath parser only tokenizes. The renderer installs its own math
// rules, but texmath still expects a synchronous engine object at setup time.
export default {
  renderToString(...args) {
    if (!mathEngine) throw new Error('公式引擎尚未加载。');
    return mathEngine.renderToString(...args);
  }
};
