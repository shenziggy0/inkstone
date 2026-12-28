import test from 'node:test';
import assert from 'node:assert/strict';
import katex from 'katex';
import { PHYSICS_MACROS, expandPhysicsLatex } from '../src/math-physics.js';

const render = tex => katex.renderToString(expandPhysicsLatex(tex), {
  throwOnError: true,
  macros: { ...PHYSICS_MACROS }
});

const samples = [
  // Auto-sized delimiters.
  String.raw`\qty(x+1)`, String.raw`\qty[x+1]`, String.raw`\qty{x+1}`, String.raw`\qty|x+1|`,
  String.raw`\qty*(x+1)`, String.raw`\qty*[x+1]`, String.raw`\qty*{x+1}`, String.raw`\qty*|x+1|`,
  String.raw`\pqty{\frac{a}{b}}`, String.raw`\bqty{a+b}`, String.raw`\Bqty{a+b}`, String.raw`\vqty{a+b}`,
  String.raw`\abs*{x}`, String.raw`\norm*{x}`, String.raw`\eval{\frac{a}{b}}_0^1`, String.raw`\eval[2]{\frac{a}{b}}`,
  // Derivatives and functional derivatives.
  String.raw`\dv{x}`, String.raw`\dv{f}{x}`, String.raw`\dv[n]{f}{x}`, String.raw`\dv*{f}{x}`,
  String.raw`\pdv{x}`, String.raw`\pdv{f}{x}`, String.raw`\pdv[n]{f}{x}`, String.raw`\pdv{f}{x}{y}`,
  String.raw`\fdv{F}{f}`, String.raw`\fdv[n]{F}{f}`, String.raw`\var{x}`, String.raw`\dd{x}`,
  // Dirac notation.
  String.raw`\bra{a}`, String.raw`\ket{b}`, String.raw`\braket{a}{b}`, String.raw`\braket{a}`,
  String.raw`\ketbra{a}{b}`, String.raw`\ketbra{a}`, String.raw`\dyad{a}{b}`, String.raw`\op{a}{b}`,
  String.raw`\expval{A}`, String.raw`\expval{A}{\psi}`, String.raw`\ev{A}`, String.raw`\ev{A}{\psi}`,
  String.raw`\matrixel{a}{H}{b}`, String.raw`\mel{a}{H}{b}`, String.raw`\ip{a}{b}`,
  // Vectors and calculus operators.
  String.raw`\vb{a}`, String.raw`\vb*{a}`, String.raw`\va{a}`, String.raw`\vu{a}`,
  String.raw`\grad f`, String.raw`\div E`, String.raw`\curl A`, String.raw`\laplacian f`,
  String.raw`a \cross b`, String.raw`a \cp b`, String.raw`a \vdot b`, String.raw`a \dotproduct b`,
  // Matrix shortcuts.
  String.raw`\mqty(a & b \\ c & d)`, String.raw`\mqty[a & b \\ c & d]`, String.raw`\mqty|a & b \\ c & d|`,
  String.raw`\pmqty{1 & 0 \\ 0 & 1}`, String.raw`\bmqty{1 & 0 \\ 0 & 1}`, String.raw`\vmqty{1 & 0 \\ 0 & 1}`,
  String.raw`\smqty{a & b \\ c & d}`, String.raw`\dmat{a,b,c}`, String.raw`\admat{a,b}`,
  String.raw`\imat{3}`, String.raw`\zmat{2}{3}`, String.raw`\xmat{\alpha}{2}{2}`,
  // Operators and special functions.
  String.raw`\tr(A)`, String.raw`\Tr(A)`, String.raw`\rank(A)`, String.raw`\erf(x)`,
  String.raw`\Res f`, String.raw`\pv`, String.raw`\PV`, String.raw`\Re z`, String.raw`\Im z`,
  String.raw`\order{n^2}`, String.raw`\comm{A}{B}`, String.raw`\anticomm{A}{B}`, String.raw`\pb{f}{g}`
];

test('every physics sample expands to KaTeX without errors', () => {
  for (const sample of samples) {
    assert.doesNotThrow(() => render(sample), sample);
  }
});

test('expansion handles nested braces and optional arguments', () => {
  const nested = String.raw`\frac{\pdv{f}{x}}{1+\qty(\frac{a}{b})}`;
  assert.doesNotThrow(() => render(nested));
  const derivative = expandPhysicsLatex(String.raw`\pdv[2]{\frac{A}{B}}{\frac{x}{y}}`);
  assert.match(derivative, /\\partial\^\{2\}/);
  assert.match(derivative, /\\frac\{A\}\{B\}/);
  assert.match(derivative, /\\frac\{x\}\{y\}\^\{2\}/);
  const braket = expandPhysicsLatex(String.raw`\braket{a}`);
  assert.equal(braket, String.raw`\left\langle a\middle|a\right\rangle`);
  assert.equal(expandPhysicsLatex(String.raw`\qty*|x|`), '|x|');
  assert.match(expandPhysicsLatex(String.raw`\qty(x)`), /\\left\(x\\right\)/);
});

test('out-of-range matrix sizes are not expanded', () => {
  for (const sample of [String.raw`\imat{0}`, String.raw`\imat{11}`, String.raw`\imat{999999}`, String.raw`\zmat{1}{99}`, String.raw`\xmat{a}{0}{2}`]) {
    const expanded = expandPhysicsLatex(sample);
    assert.equal(expanded, sample);
    assert.ok(expanded.length < 200);
  }
});
