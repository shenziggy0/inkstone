// Store the ranges returned by the full scan. Starting a regex again at a hit
// would discard the preceding text needed by lookbehinds and multiline anchors.
import { EditorState } from '@codemirror/state';
import { DocumentSearchQuery } from './document-query.js';

const blockSize = 1024;
let state, blocks = [], total = 0;
let wordChars = [];

function indexMatches(query) {
  blocks = [];
  total = 0;
  const cursor = query.getCursor(state);
  while (!cursor.next().done) {
    const { from, to } = cursor.value;
    const slot = (total % blockSize) * 2;
    if (slot === 0) blocks.push({ base: from, offsets: new Uint16Array(blockSize * 2) });
    const block = blocks[blocks.length - 1];
    // Most blocks fit in 64k characters. Wide or very sparse ranges need 32 bits.
    if (to - block.base > 65535 && block.offsets instanceof Uint16Array)
      block.offsets = new Uint32Array(block.offsets);
    block.offsets[slot] = from - block.base;
    block.offsets[slot + 1] = to - block.base;
    total++;
  }
}

function selectedNumber({ from, to }) {
  let left = 0, right = total;
  while (left < right) {
    const mid = (left + right) >>> 1;
    const { base, offsets } = blocks[Math.floor(mid / blockSize)];
    const slot = (mid % blockSize) * 2;
    const start = base + offsets[slot];
    if (start === from) return base + offsets[slot + 1] === to ? mid + 1 : 0;
    if (start < from) left = mid + 1;
    else right = mid;
  }
  return 0;
}

self.onmessage = ({ data }) => {
  if (data.doc !== undefined) {
    state = EditorState.create({ doc: data.doc, extensions: [
      EditorState.languageData.of(() => wordChars.map(value => ({ wordChars: value })))
    ] });
  }
  if (data.query) {
    wordChars = data.wordChars;
    indexMatches(new DocumentSearchQuery(data.query));
  }
  self.postMessage({ id: data.id, total, selected: selectedNumber(data.selection) });
};
