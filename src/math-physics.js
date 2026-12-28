/**
 * A pure expansion layer for the LaTeX `physics` package on top of KaTeX.
 *
 * KaTeX has no native physics extension. Commands that take arguments are
 * expanded into standard LaTeX/KaTeX before rendering, while zero-argument
 * operators are also exported as KaTeX macros. Expansion handles nested braces,
 * optional arguments, star variants and the bracket delimiters `(...)`, `[...]`,
 * `{...}` and `|...|`. Nothing here touches the DOM, so the module is shared by
 * the renderer and unit tests.
 */

export const PHYSICS_MACROS = Object.freeze({
  '\\abs': '\\left|#1\\right|',
  '\\absolutevalue': '\\left|#1\\right|',
  '\\norm': '\\left\\lVert #1\\right\\rVert ',
  '\\pqty': '\\left(#1\\right)',
  '\\bqty': '\\left[#1\\right]',
  '\\Bqty': '\\left\\{#1\\right\\}',
  '\\vqty': '\\left|#1\\right|',
  '\\order': '\\mathcal{O}\\left(#1\\right)',
  '\\eval': '\\left.#1\\right|',
  '\\evaluated': '\\left.#1\\right|',
  '\\comm': '\\left[#1,#2\\right]',
  '\\commutator': '\\left[#1,#2\\right]',
  '\\anticomm': '\\left\\{#1,#2\\right\\}',
  '\\anticommutator': '\\left\\{#1,#2\\right\\}',
  '\\pb': '\\left\\{#1,#2\\right\\}_{\\mathrm{PB}}',
  '\\poissonbracket': '\\left\\{#1,#2\\right\\}_{\\mathrm{PB}}',
  '\\dd': '\\mathrm{d}#1',
  '\\variance': '\\operatorname{Var}\\left(#1\\right)',
  '\\std': '\\operatorname{Std}\\left(#1\\right)',
  '\\grad': '\\nabla',
  '\\div': '\\nabla\\cdot',
  '\\curl': '\\nabla\\times',
  '\\laplacian': '\\nabla^2',
  '\\cross': '\\times',
  '\\cp': '\\times',
  '\\vdot': '\\cdot',
  '\\dotproduct': '\\cdot',
  '\\vb': '\\mathbf{#1}',
  '\\vectorbold': '\\mathbf{#1}',
  '\\va': '\\vec{#1}',
  '\\vectorarrow': '\\vec{#1}',
  '\\vu': '\\hat{#1}',
  '\\vectorunit': '\\hat{#1}',
  '\\tr': '\\operatorname{Tr}',
  '\\Tr': '\\operatorname{Tr}',
  '\\rank': '\\operatorname{rank}',
  '\\erf': '\\operatorname{erf}',
  '\\Res': '\\operatorname{Res}',
  '\\pv': '\\mathcal{P}',
  '\\PV': '\\operatorname{PV}',
  '\\Re': '\\operatorname{Re}',
  '\\Im': '\\operatorname{Im}'
});

const ZERO_ARG = Object.freeze({
  '\\grad': '\\nabla',
  '\\div': '\\nabla\\cdot',
  '\\curl': '\\nabla\\times',
  '\\laplacian': '\\nabla^2',
  '\\cross': '\\times',
  '\\cp': '\\times',
  '\\vdot': '\\cdot',
  '\\dotproduct': '\\cdot',
  '\\tr': '\\operatorname{Tr}',
  '\\Tr': '\\operatorname{Tr}',
  '\\rank': '\\operatorname{rank}',
  '\\erf': '\\operatorname{erf}',
  '\\Res': '\\operatorname{Res}',
  '\\pv': '\\mathcal{P}',
  '\\PV': '\\operatorname{PV}',
  '\\Re': '\\operatorname{Re}',
  '\\Im': '\\operatorname{Im}'
});

const skipSpaces = (tex, at) => {
  let index = at;
  while (index < tex.length && /\s/.test(tex[index])) index++;
  return index;
};

/** Read a balanced pair starting at `at` (`source[at]` must be `open`). */
function readBalanced(tex, at, open, close) {
  if (tex[at] !== open) return null;
  let depth = 0;
  for (let index = at; index < tex.length; index++) {
    const character = tex[index];
    if (character === '\\') { index++; continue; }
    if (character === open) depth++;
    else if (character === close) {
      depth--;
      if (depth === 0) return { content: tex.slice(at + 1, index), end: index + 1 };
    }
  }
  return null;
}

/** Read a delimiter pair whose inner braces must not close the delimiter. */
function readDelimited(tex, at, open, close) {
  if (tex[at] !== open) return null;
  let depth = 0;
  let braces = 0;
  for (let index = at; index < tex.length; index++) {
    const character = tex[index];
    if (character === '\\') { index++; continue; }
    if (character === '{') braces++;
    else if (character === '}' && braces > 0) braces--;
    if (braces > 0) continue;
    if (character === open) depth++;
    else if (character === close) {
      depth--;
      if (depth === 0) return { content: tex.slice(at + 1, index), end: index + 1 };
    }
  }
  return null;
}

/** A vertical bar delimiter closes at the next unescaped `|` outside braces. */
function readPipe(tex, at) {
  if (tex[at] !== '|') return null;
  let braces = 0;
  for (let index = at + 1; index < tex.length; index++) {
    const character = tex[index];
    if (character === '\\') { index++; continue; }
    if (character === '{') braces++;
    else if (character === '}' && braces > 0) braces--;
    else if (character === '|' && braces === 0) return { content: tex.slice(at + 1, index), end: index + 1 };
  }
  return null;
}

/** One TeX argument; accepts a braced group or a single token. */
function readArgument(tex, at) {
  const start = skipSpaces(tex, at);
  if (start >= tex.length) return null;
  if (tex[start] === '{') return readBalanced(tex, start, '{', '}');
  if (tex[start] === '\\') {
    const match = /^\\(?:[A-Za-z]+|.)/.exec(tex.slice(start));
    if (match) return { content: match[0], end: start + match[0].length };
    return null;
  }
  return { content: tex[start], end: start + 1 };
}

function readGroups(tex, at, max = Infinity) {
  const groups = [];
  let index = at;
  while (groups.length < max) {
    const next = skipSpaces(tex, index);
    if (tex[next] !== '{') break;
    const group = readBalanced(tex, next, '{', '}');
    if (!group) break;
    groups.push(group.content);
    index = group.end;
  }
  return { groups, end: index };
}

function readStar(tex, at) {
  const index = skipSpaces(tex, at);
  if (tex[index] === '*') return { star: true, end: skipSpaces(tex, index + 1) };
  return { star: false, end: index };
}

function readDelimiter(tex, at) {
  const index = skipSpaces(tex, at);
  const character = tex[index];
  if (character === '(') return { kind: '(', ...readDelimited(tex, index, '(', ')') };
  if (character === '[') return { kind: '[', ...readDelimited(tex, index, '[', ']') };
  if (character === '{') return { kind: '{', ...readBalanced(tex, index, '{', '}') };
  if (character === '|') return { kind: '|', ...readPipe(tex, index) };
  return null;
}

export function expandPhysicsLatex(tex) {
  const source = String(tex ?? '');
  return expand(source);

  function expand(input) {
    let output = '';
    let index = 0;
    while (index < input.length) {
      const character = input[index];
      if (character !== '\\') { output += character; index++; continue; }
      if (index + 1 >= input.length) { output += character; index++; continue; }
      const next = input[index + 1];
      if (!/[A-Za-z]/.test(next)) { output += input.slice(index, index + 2); index += 2; continue; }
      const match = /^\\([A-Za-z]+)/.exec(input.slice(index));
      const name = `\\${match[1]}`;
      const after = index + match[0].length;
      if (Object.prototype.hasOwnProperty.call(ZERO_ARG, name)) {
        const replacement = ZERO_ARG[name];
        output += /[A-Za-z]$/.test(replacement) && /[A-Za-z]/.test(input[after] || '') ? `${replacement} ` : replacement;
        index = after;
        continue;
      }
      const handled = command(name, after, input);
      if (handled) {
        const text = handled.text;
        output += /[A-Za-z]$/.test(text) && /[A-Za-z]/.test(input[handled.end] || '') ? `${text} ` : text;
        index = handled.end;
        continue;
      }
      output += match[0];
      index = after;
    }
    return output;
  }

  function command(name, after, input) {
    // Auto-sizing delimiters.
    if (name === '\\qty') {
      const star = readStar(input, after);
      const parsed = readDelimiter(input, star.end);
      if (!parsed) return null;
      const body = expand(parsed.content);
      if (star.star) {
        if (parsed.kind === '(') return { text: `(${body})`, end: parsed.end };
        if (parsed.kind === '[') return { text: `[${body}]`, end: parsed.end };
        if (parsed.kind === '{') return { text: `\\{${body}\\}`, end: parsed.end };
        return { text: `|${body}|`, end: parsed.end };
      }
      if (parsed.kind === '(') return { text: `\\left(${body}\\right)`, end: parsed.end };
      if (parsed.kind === '[') return { text: `\\left[${body}\\right]`, end: parsed.end };
      if (parsed.kind === '{') return { text: `\\left\\{${body}\\right\\}`, end: parsed.end };
      return { text: `\\left|${body}\\right|`, end: parsed.end };
    }
    const wrappers = {
      '\\pqty': '(',
      '\\bqty': '[',
      '\\Bqty': '{',
      '\\vqty': '|',
      '\\abs': '|',
      '\\absolutevalue': '|',
      '\\norm': '||'
    };
    if (Object.prototype.hasOwnProperty.call(wrappers, name)) {
      const star = readStar(input, after);
      const argument = readArgument(input, star.end);
      if (!argument) return null;
      const body = expand(argument.content);
      const kind = wrappers[name];
      if (star.star) {
        if (kind === '(') return { text: `(${body})`, end: argument.end };
        if (kind === '[') return { text: `[${body}]`, end: argument.end };
        if (kind === '{') return { text: `\\{${body}\\}`, end: argument.end };
        if (kind === '||') return { text: `\\lVert ${body}\\rVert`, end: argument.end };
        return { text: `|${body}|`, end: argument.end };
      }
      if (kind === '(') return { text: `\\left(${body}\\right)`, end: argument.end };
      if (kind === '[') return { text: `\\left[${body}\\right]`, end: argument.end };
      if (kind === '{') return { text: `\\left\\{${body}\\right\\}`, end: argument.end };
      if (kind === '||') return { text: `\\left\\lVert ${body}\\right\\rVert`, end: argument.end };
      return { text: `\\left|${body}\\right|`, end: argument.end };
    }
    if (name === '\\eval' || name === '\\evaluated') {
      const star = readStar(input, after);
      let cursor = star.end;
      const next = skipSpaces(input, cursor);
      if (input[next] === '[') {
        const optional = readDelimited(input, next, '[', ']');
        if (optional) cursor = optional.end;
      }
      const argument = readArgument(input, cursor);
      if (!argument) return null;
      const body = expand(argument.content);
      return { text: star.star ? `.${body}|` : `\\left.${body}\\right|`, end: argument.end };
    }

    // Derivatives, partial derivatives and functional derivatives.
    if (name === '\\dv' || name === '\\pdv' || name === '\\fdv') {
      const star = readStar(input, after);
      let cursor = star.end;
      let order = null;
      const next = skipSpaces(input, cursor);
      if (input[next] === '[') {
        const optional = readDelimited(input, next, '[', ']');
        if (!optional) return null;
        order = expand(optional.content).trim();
        cursor = optional.end;
      }
      const max = name === '\\pdv' ? 8 : 2;
      const { groups, end } = readGroups(input, cursor, max);
      if (!groups.length) return null;
      const values = groups.map(group => expand(group));
      const d = name === '\\dv' && star.star ? 'd' : name === '\\dv' ? '\\mathrm{d}' : name === '\\pdv' ? '\\partial' : '\\delta';
      if (name === '\\pdv') {
        if (values.length === 1) {
          const exponent = order && order !== '1' ? `^{${order}}` : '';
          return { text: `\\frac{${d}${exponent}}{${d} ${values[0]}${exponent}}`, end };
        }
        const numerator = values[0];
        const variables = values.slice(1);
        const count = order || String(variables.length);
        const exponent = count && count !== '1' ? `^{${count}}` : '';
        const denominator = variables.length === 1
          ? `${d} ${variables[0]}${exponent}`
          : variables.map(variable => `${d} ${variable}`).join(' ');
        return { text: `\\frac{${d}${exponent} ${numerator}}{${denominator}}`, end };
      }
      const exponent = order && order !== '1' ? `^{${order}}` : '';
      if (values.length === 1) {
        return { text: `\\frac{${d}${exponent}}{${d} ${values[0]}${exponent}}`, end };
      }
      return {
        text: `\\frac{${d}${exponent} ${values[0]}}{${d} ${values[1]}${exponent}}`,
        end
      };
    }
    if (name === '\\dd') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      return { text: `\\mathrm{d}${expand(argument.content)}`, end: argument.end };
    }
    if (name === '\\var' || name === '\\variance' || name === '\\std') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      const label = name === '\\std' ? 'Std' : 'Var';
      return { text: `\\operatorname{${label}}\\left(${expand(argument.content)}\\right)`, end: argument.end };
    }

    // Dirac notation.
    if (name === '\\bra') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      return { text: `\\left\\langle ${expand(argument.content)}\\right|`, end: argument.end };
    }
    if (name === '\\ket') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      return { text: `\\left|${expand(argument.content)}\\right\\rangle`, end: argument.end };
    }
    if (name === '\\braket') {
      const { groups, end } = readGroups(input, after, 2);
      if (!groups.length) return null;
      const values = groups.map(group => expand(group));
      if (values.length === 1) return { text: `\\left\\langle ${values[0]}\\middle|${values[0]}\\right\\rangle`, end };
      return { text: `\\left\\langle ${values[0]}\\middle|${values[1]}\\right\\rangle`, end };
    }
    if (name === '\\ketbra' || name === '\\dyad' || name === '\\op') {
      const { groups, end } = readGroups(input, after, 2);
      if (!groups.length) return null;
      const values = groups.map(group => expand(group));
      const right = values[1] ?? values[0];
      return { text: `\\left|${values[0]}\\right\\rangle\\!\\left\\langle ${right}\\right|`, end };
    }
    if (name === '\\expval' || name === '\\ev' || name === '\\expectationvalue') {
      const { groups, end } = readGroups(input, after, 2);
      if (!groups.length) return null;
      const values = groups.map(group => expand(group));
      if (values.length === 1) return { text: `\\left\\langle ${values[0]}\\right\\rangle`, end };
      return { text: `\\left\\langle ${values[1]}\\middle|${values[0]}\\middle|${values[1]}\\right\\rangle`, end };
    }
    if (name === '\\matrixel' || name === '\\mel' || name === '\\matrixelement') {
      const { groups, end } = readGroups(input, after, 3);
      if (groups.length < 3) return null;
      const values = groups.map(group => expand(group));
      return { text: `\\left\\langle ${values[0]}\\middle|${values[1]}\\middle|${values[2]}\\right\\rangle`, end };
    }
    if (name === '\\ip') {
      const { groups, end } = readGroups(input, after, 2);
      if (!groups.length) return null;
      const values = groups.map(group => expand(group));
      const right = values[1] ?? values[0];
      return { text: `\\left\\langle ${values[0]}\\middle|${right}\\right\\rangle`, end };
    }

    // Vectors.
    if (name === '\\vb' || name === '\\vectorbold') {
      const star = readStar(input, after);
      const argument = readArgument(input, star.end);
      if (!argument) return null;
      const body = expand(argument.content);
      return { text: star.star ? `\\boldsymbol{${body}}` : `\\mathbf{${body}}`, end: argument.end };
    }
    if (name === '\\va' || name === '\\vectorarrow') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      return { text: `\\vec{${expand(argument.content)}}`, end: argument.end };
    }
    if (name === '\\vu' || name === '\\vectorunit') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      return { text: `\\hat{${expand(argument.content)}}`, end: argument.end };
    }

    // Matrices.
    if (name === '\\mqty') {
      const star = readStar(input, after);
      const parsed = readDelimiter(input, star.end);
      if (!parsed) return null;
      const body = expand(parsed.content);
      const env = parsed.kind === '[' ? 'bmatrix' : parsed.kind === '|' ? 'vmatrix' : 'pmatrix';
      return { text: `\\begin{${env}}${body}\\end{${env}}`, end: parsed.end };
    }
    if (name === '\\pmqty' || name === '\\bmqty' || name === '\\vmqty' || name === '\\smqty') {
      const star = readStar(input, after);
      const argument = readArgument(input, star.end);
      if (!argument) return null;
      const body = expand(argument.content);
      if (name === '\\pmqty') return { text: `\\begin{pmatrix}${body}\\end{pmatrix}`, end: argument.end };
      if (name === '\\bmqty') return { text: `\\begin{bmatrix}${body}\\end{bmatrix}`, end: argument.end };
      if (name === '\\vmqty') return { text: `\\begin{vmatrix}${body}\\end{vmatrix}`, end: argument.end };
      return { text: `\\begin{smallmatrix}${body}\\end{smallmatrix}`, end: argument.end };
    }
    if (name === '\\dmat' || name === '\\admat') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      const items = splitTopLevel(expand(argument.content), ',');
      if (!items.length || items.length > 50) return null;
      const size = items.length;
      const rows = [];
      for (let row = 0; row < size; row++) {
        const cells = [];
        for (let column = 0; column < size; column++) {
          const index = name === '\\dmat' ? (row === column ? row : -1) : (row + column === size - 1 ? row : -1);
          cells.push(index === -1 ? '0' : items[index]);
        }
        rows.push(cells.join(' & '));
      }
      return { text: `\\begin{pmatrix}${rows.join(' \\\\ ')}\\end{pmatrix}`, end: argument.end };
    }
    if (name === '\\imat' || name === '\\zmat' || name === '\\xmat') {
      const expected = name === '\\imat' ? 1 : name === '\\zmat' ? 2 : 3;
      const { groups, end } = readGroups(input, after, expected);
      if (groups.length < expected) return null;
      if (name === '\\imat') {
        const n = matrixSize(groups[0]);
        if (n === null) return null;
        const rows = Array.from({ length: n }, (_, row) =>
          Array.from({ length: n }, (_, column) => row === column ? '1' : '0').join(' & '));
        return { text: `\\begin{pmatrix}${rows.join(' \\\\ ')}\\end{pmatrix}`, end };
      }
      if (name === '\\zmat') {
        const rowsCount = matrixSize(groups[0]);
        const columnsCount = matrixSize(groups[1]);
        if (rowsCount === null || columnsCount === null) return null;
        const rows = Array.from({ length: rowsCount }, () => Array.from({ length: columnsCount }, () => '0').join(' & '));
        return { text: `\\begin{pmatrix}${rows.join(' \\\\ ')}\\end{pmatrix}`, end };
      }
      const element = expand(groups[0]);
      const rowsCount = matrixSize(groups[1]);
      const columnsCount = matrixSize(groups[2]);
      if (rowsCount === null || columnsCount === null) return null;
      const rows = Array.from({ length: rowsCount }, () => Array.from({ length: columnsCount }, () => element).join(' & '));
      return { text: `\\begin{pmatrix}${rows.join(' \\\\ ')}\\end{pmatrix}`, end };
    }

    // Operators with arguments.
    if (name === '\\order') {
      const argument = readArgument(input, after);
      if (!argument) return null;
      return { text: `\\mathcal{O}\\left(${expand(argument.content)}\\right)`, end: argument.end };
    }
    if (name === '\\comm' || name === '\\commutator') {
      const { groups, end } = readGroups(input, after, 2);
      if (groups.length < 2) return null;
      const values = groups.map(group => expand(group));
      return { text: `\\left[${values[0]},${values[1]}\\right]`, end };
    }
    if (name === '\\anticomm' || name === '\\anticommutator') {
      const { groups, end } = readGroups(input, after, 2);
      if (groups.length < 2) return null;
      const values = groups.map(group => expand(group));
      return { text: `\\left\\{${values[0]},${values[1]}\\right\\}`, end };
    }
    if (name === '\\pb' || name === '\\poissonbracket') {
      const { groups, end } = readGroups(input, after, 2);
      if (groups.length < 2) return null;
      const values = groups.map(group => expand(group));
      return { text: `\\left\\{${values[0]},${values[1]}\\right\\}_{\\mathrm{PB}}`, end };
    }
    return null;
  }
}

/** Split on top-level commas while keeping nested braces together. */
function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') { index++; continue; }
    if (character === '{' || character === '(' || character === '[') depth++;
    else if ((character === '}' || character === ')' || character === ']') && depth > 0) depth--;
    else if (character === separator && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map(part => part.trim()).filter(Boolean);
}

/** Matrix dimensions are restricted to 1..10 to keep expansion bounded. */
function matrixSize(text) {
  const value = Number(String(text).trim());
  return Number.isInteger(value) && value >= 1 && value <= 10 ? value : null;
}
