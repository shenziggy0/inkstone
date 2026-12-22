import { CharCategory, EditorState, findClusterBreak } from '@codemirror/state';
import { SearchQuery } from '@codemirror/search';

// Cache by immutable document, not by selection. Omit the file signature
// during matching, then report UTF-16 offsets in the original document.
const bodies = new WeakMap();
function searchBody(doc) {
  let body = bodies.get(doc);
  if (!body) {
    const start = doc.sliceString(0, 1) === '\uFEFF' ? 1 : 0;
    body = { start, text: doc.sliceString(start) };
    bodies.set(doc, body);
  }
  return body;
}

function wordBoundary(text, pos, categorize) {
  const before = text.slice(findClusterBreak(text, pos, false), pos);
  const after = text.slice(pos, findClusterBreak(text, pos));
  return categorize(before) !== CharCategory.Word || categorize(after) !== CharCategory.Word;
}

// CodeMirror's multiline cursor skips an empty match at the scan start.
// Native matchAll advances empty matches by Unicode scalar, including at
// offset zero. Keep the full input for anchors, lookbehind and captures.
function* regexHits(spec, state, from, to) {
  const { text, start } = searchBody(state.doc);
  const expression = new RegExp(spec.search, spec.caseSensitive ? 'gmu' : 'gimu');
  const categorize = spec.wholeWord && state.charCategorizer(state.selection.main.head);
  expression.lastIndex = Math.max(0, from - start);
  for (const match of text.matchAll(expression)) {
    const left = match.index, right = left + match[0].length;
    if (right + start > to) break;
    if (left + start < from) continue;
    if (categorize && right > left &&
        (!wordBoundary(text, left, categorize) || !wordBoundary(text, right, categorize))) continue;
    if (spec.test && !spec.test(match[0], state, left + start, right + start)) continue;
    yield { from: left + start, to: right + start, precise: true, match };
  }
}

export class DocumentSearchQuery extends SearchQuery {
  getCursor(state, from = 0, to) {
    if (!this.regexp) return super.getCursor(state, from, to);
    if (!state.doc) state = EditorState.create({ doc: state });
    const hits = regexHits(this, state, from, to ?? state.doc.length);
    return {
      done: false,
      next() {
        const result = hits.next();
        this.done = result.done;
        this.value = result.value;
        return this;
      },
      [Symbol.iterator]() { return this; }
    };
  }

  // The count worker and all editor actions must see the same matches.
  create() {
    const query = super.create();
    if (!this.regexp) return query;
    const cursor = this.getCursor.bind(this);
    // The current empty hit is an insertion point. Skip it for navigation
    // without skipping a neighboring scalar or an adjacent nonempty hit.
    const first = (state, from, to, skip = -1) => {
      for (const hit of cursor(state, from, to)) {
        if (hit.from !== skip || hit.to !== skip) return hit;
      }
      return null;
    };
    const last = (state, from, to, skip = -1) => {
      let result = null;
      for (const hit of cursor(state, from, to)) {
        if (hit.from !== skip || hit.to !== skip) result = hit;
      }
      return result;
    };
    return {
      spec: this,
      nextMatch(state, from, to) {
        const skip = from === to && state.selection.main.empty ? to : -1;
        return first(state, to, state.doc.length, skip) ?? first(state, 0, from);
      },
      prevMatch(state, from, to) {
        const skip = from === to && state.selection.main.empty ? from : -1;
        return last(state, 0, from, skip) ?? last(state, to, state.doc.length);
      },
      matchAll(state, limit) {
        const hits = [];
        for (const hit of cursor(state)) {
          if (hits.length >= limit) return null;
          hits.push(hit);
        }
        return hits;
      },
      highlight(state, from, to, add) {
        for (const hit of cursor(state, Math.max(0, from - 250), to + 250)) add(hit.from, hit.to);
      },
      // Missing optional groups expand to empty text, not the string "undefined".
      getReplacement(result) {
        return query.getReplacement(result.match.includes(undefined)
          ? { ...result, match: result.match.map(value => value ?? '') }
          : result);
      }
    };
  }
}
