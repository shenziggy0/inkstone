import { syntaxTree } from '@codemirror/language';
import { isolateHistory } from '@codemirror/commands';

const blocks = [
  ['一级标题','h1','# '], ['二级标题','h2','## '], ['三级标题','h3','### '],
  ['任务清单','todo','- [ ] '], ['无序列表','list','- '], ['有序列表','number','1. '],
  ['引用','quote','> '], ['表格','table','| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |',2],
  ['代码块','code','```js\n\n```',6], ['数学公式','math','$$\n\n$$',3],
  ['流程图','diagram','```mermaid\nflowchart LR\n  A[开始] --> B[完成]\n```'],
  ['文内目录','toc','[TOC]\n'], ['分隔线','hr','---\n'], ['插入图片','image','']
];

function inCode(state, pos) {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (['FencedCode','CodeBlock','InlineCode','HTMLBlock'].includes(node.name)) return true;
  }
  return false;
}
function replace(view, from, to, insert, offset = insert.length) {
  view.dispatch({ changes: {from,to,insert}, selection: {anchor:from+offset}, scrollIntoView:true,
    annotations: isolateHistory.of('full'), userEvent: 'input.complete' });
}

// Store standard relative Markdown links so other editors and exports agree.
export function documentHref(origin, target) {
  const parts = value => value.replaceAll('\\','/').split('/');
  const base = parts(origin).slice(0,-1), link = parts(target);
  if (base[0] !== link[0]) return null;
  let i = 0;
  while (i < base.length && base[i] === link[i]) i++;
  const encode = value => encodeURIComponent(value).replaceAll('(', '%28').replaceAll(')', '%29');
  return '../'.repeat(base.length-i) + link.slice(i).map(encode).join('/');
}

export function writingCompletion(onCommand, references) {
  return async context => {
    const {state,pos} = context;
    if (!state.selection.main.empty) return null;
    const prefix = state.sliceDoc(state.doc.lineAt(pos).from,pos);
    const slash = /^ {0,3}\/([\p{L}\p{N}-]*)$/u.exec(prefix);
    const wiki = /\[\[([^\[\]\n]*)$/.exec(prefix);
    if (!(slash || wiki) || inCode(state,pos)) return null;
    if (slash) {
      const query = slash[1].toLowerCase();
      const options = blocks.filter(([name,alias]) => name.includes(query) || alias.startsWith(query))
        .map(([label,alias,insert,offset]) => ({
          label, detail: '/' + alias, type: 'keyword',
          apply(view, _completion, from, to) {
            replace(view, from, to, insert, offset);
            if (alias === 'image') onCommand('image');
          }
        }));
      return options.length ? { from: pos-query.length-1, options, filter:false } : null;
    }
    if (!references) return null;
    const results = await references(wiki[1]);
    if (context.aborted || !results.length) return null;
    const options = results.map(({label,detail,href}) => ({
      label, detail, type:'reference',
      apply(view, _completion, from, to) {
        const tail = view.state.sliceDoc(to,to+2).match(/^\]{1,2}/)?.[0]?.length || 0;
        const text = label.replace(/[\\[\]]/g, '\\$&');
        replace(view, from, to + tail, `[${text}](${href})`);
      }
    }));
    return { from: pos-wiki[0].length, options, filter:false };
  };
}
