'use strict';

// Windows also starts git as git.exe and npm as npm.cmd. Every part that reads a command drops that ending
// here, so that all of them see the same command (#782). A folder stays: ./git.exe can be any program.
// scripts/host-plugin-generate.js copies this file next to observations.js in the core skill.
const WINDOWS_NAME = /^([\w+-][\w.+-]*)\.(?:exe|cmd|bat|com)$/i;

const plainName = word => {
  const match = WINDOWS_NAME.exec(word);
  return match ? match[1].toLowerCase() : word;
};
// The same for the first word of one command, and for every word of a longer text.
const plainCommand = command => String(command).replace(/^\S+/, plainName);
const plainWords = text => String(text).replace(/[^\s;&|()"']+/g, plainName);

module.exports = { plainName, plainCommand, plainWords };
