'use strict';

const path = require('node:path');
const { readCommand, reveal } = require('../../hooks/scripts/lib/command-read');

// The files that a shell command writes, for the plain forms: a redirect, tee, and sed -i. What cannot be read
// is left out. readCommand hides quoted separators and drops here-documents, so what is left belongs to the shell.
// shortcut: readCommand puts the script of `bash -c` after the rest, so a later cd moves its files; needs the order kept there.
function writtenFiles(command, cwd) {
  const files = new Set();
  let folder = cwd; // null after a cd that cannot be read
  const add = word => {
    const target = reveal(word || '');
    if (!target || /[$`*?{}]/.test(target) || target === '/dev/null' || (!folder && !path.isAbsolute(target))) return;
    files.add(path.resolve(folder || cwd, target));
  };
  for (const part of readCommand(command).split(/\n|&&|\|\||;|(?<!>)[|]|(?<![<>])&(?!>)/)) {
    // A redirect goes away together with its target, and only one of standard output is a write.
    const rest = part.replace(/(?:(?<!\S)(\d+)|&)?(>>|>\||>|<<<|<)(&?)\s*([^\s<>()]*)/g, (_, from, arrow, to, target) => {
      if (arrow[0] === '>' && !to && (from ?? '1') === '1') add(target);
      return ' ';
    });
    const words = (rest.replace(/\)/g, ' ').match(/\S+/g) || []).map(reveal);
    const name = path.posix.basename(words.shift() || '');
    if (/^\(*(?:cd|pushd|popd)$/.test(name)) {
      folder = folder && name === 'cd' && words.length === 1 && !/[$`*?{}]|^-/.test(words[0]) ? path.resolve(folder, words[0]) : null;
    } else if (/^\(*tee$/.test(name)) {
      words.filter(word => !word.startsWith('-')).forEach(add);
    } else if (/^\(*sed$/.test(name) && words.some(word => /^(?:-[nErsuz]*i|--in-place)/.test(word))) {
      const scripts = words.some(word => /^(?:-[nErsuz]*[ef]|--(?:expression|file)\b)/.test(word));
      const operands = words.filter((word, i) => !word.startsWith('-') && !/^(?:-[nErsuz]*[ef]|--(?:expression|file))$/.test(words[i - 1] || ''));
      operands.slice(scripts ? 0 : 1).forEach(add);
    }
  }
  return [...files];
}

module.exports = { writtenFiles };
