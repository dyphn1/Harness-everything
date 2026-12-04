'use strict';

const fs = require('fs');

function generatedCopyMatches(source, generated) {
  try {
    return fs.readFileSync(source).equals(fs.readFileSync(generated));
  } catch {
    return false;
  }
}

module.exports = { generatedCopyMatches };
