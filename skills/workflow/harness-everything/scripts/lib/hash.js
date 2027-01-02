'use strict';
// SHA-256 and SHA-1 of a text, as hex. node:crypto is loaded with the first hash, since loading it takes a hook process 8 ms.
const digest = name => text => require('node:crypto').createHash(name).update(String(text), 'utf8').digest('hex');

module.exports = { sha256: digest('sha256'), sha1: digest('sha1') };
