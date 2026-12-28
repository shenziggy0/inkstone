// Document extensions recognised by Inkstone, aligned with Typora 1.14.18.
// Kept as one shared module so command-line handling, folder search, the file
// tree, dialogs and packaging associations cannot drift apart.

const path = require('node:path');

const MARKDOWN_EXTENSIONS = Object.freeze([
  'md', 'markdown', 'mmd', 'mdown', 'mkd', 'mdwn', 'mdtxt', 'mdtext',
  'rmarkdown', 'rmd', 'apib', 'qmd', 'mdx'
]);
const PLAIN_TEXT_EXTENSIONS = Object.freeze(['txt', 'text']);
const SUPPORTED_EXTENSIONS = Object.freeze([...MARKDOWN_EXTENSIONS, ...PLAIN_TEXT_EXTENSIONS]);

const extensionOf = name => path.extname(String(name ?? '')).slice(1).toLowerCase();
const isMarkdownExtension = name => MARKDOWN_EXTENSIONS.includes(extensionOf(name));
const isPlainTextExtension = name => PLAIN_TEXT_EXTENSIONS.includes(extensionOf(name));
const isSupportedDocument = name => isMarkdownExtension(name) || isPlainTextExtension(name);

module.exports = {
  MARKDOWN_EXTENSIONS,
  PLAIN_TEXT_EXTENSIONS,
  SUPPORTED_EXTENSIONS,
  extensionOf,
  isMarkdownExtension,
  isPlainTextExtension,
  isSupportedDocument
};
