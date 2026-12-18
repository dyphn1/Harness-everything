'use strict';

function parseDuration(text) {
  const hours = /(\d+)h/.exec(text);
  const minutes = /(\d+)m/.exec(text);
  return (hours ? Number(hours[1]) * 60 : 0) + (minutes ? Number(minutes[1]) : 0);
}

module.exports = { parseDuration };
