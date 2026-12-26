// Terminal menus of the interactive installer. No install or filesystem logic lives here.
const readline = require('readline');

// Lines around the list: two scroll markers, an empty line, the key help (at most three lines) and the line of the cursor.
const LINES_AROUND = 7;
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}]/u;

const widthOf = text => [...text].reduce((sum, ch) => sum + (WIDE.test(ch) ? 2 : 1), 0);

// One screen line: a longer one would wrap, and the next redraw would start in the wrong place.
function fit(text, columns) {
  if (widthOf(text) < columns) return text;
  let out = '', width = 0;
  for (const ch of text) {
    width += WIDE.test(ch) ? 2 : 1;
    if (width > columns - 4) break;
    out += ch;
  }
  return `${out}...`;
}

function keyHelp(parts, columns) {
  const lines = [''];
  for (const part of parts) {
    const joined = lines.at(-1) ? `${lines.at(-1)}, ${part}` : part;
    if (lines.at(-1) && widthOf(joined) >= columns) lines.push(part);
    else lines[lines.length - 1] = joined;
  }
  return lines;
}

// Draws a list in place and hands every key to `onKey`, which returns the final lines when the menu is done.
function runMenu({ items, pageSize = items.length, help, line, onKey }) {
  return new Promise(resolve => {
    const { stdin, stdout } = process;
    let cursor = 0, first = 0, drawn = 0;

    function draw(lines) {
      if (drawn) readline.moveCursor(stdout, 0, -drawn);
      readline.cursorTo(stdout, 0);
      readline.clearScreenDown(stdout);
      stdout.write(lines.map(text => `${text}\n`).join(''));
      drawn = lines.length;
    }

    function render() {
      const columns = stdout.columns || 80;
      const page = Math.max(1, Math.min(pageSize, items.length, (stdout.rows || 24) - LINES_AROUND));
      first = Math.max(0, Math.min(Math.max(first, cursor - page + 1), cursor, items.length - page));
      const lines = items.slice(first, first + page).map((item, i) => `${first + i === cursor ? '> ' : '  '}${line(item)}`);
      if (page < items.length) {
        lines.unshift(first > 0 ? `  ^ ${first} more above` : '');
        const below = items.length - first - page;
        lines.push(below > 0 ? `  v ${below} more below` : '');
      }
      draw([...lines, '', ...keyHelp(help, columns)].map(text => fit(text, columns)));
    }

    function close() {
      stdout.write('\u001b[?25h');
      stdin.removeListener('keypress', handle);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
    }

    function handle(str, key) {
      if (!key) return;
      if (key.ctrl && key.name === 'c') { close(); process.exit(130); }
      if (key.name === 'up') cursor = (cursor - 1 + items.length) % items.length;
      else if (key.name === 'down') cursor = (cursor + 1) % items.length;
      const done = onKey(key.name === 'enter' ? 'return' : str === ' ' ? 'space' : key.name, items[cursor]);
      if (!done) { render(); return; }
      close();
      draw([...done.lines, '']);
      resolve(done.value);
    }

    readline.emitKeypressEvents(stdin);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    stdout.write('\u001b[?25l');
    render();
    stdin.on('keypress', handle);
  });
}

function chosenLines(items) {
  const chosen = items.filter(item => item.checked), left = items.filter(item => !item.checked);
  const name = item => String(item.name || item.id).trim().replace(/\s{2,}/g, ' ');
  if (items.length <= 8) return chosen.length ? chosen.map(item => `  ✔ ${name(item)}`) : ['  Nothing selected'];
  const without = left.length && left.length <= 8 ? ` (without ${left.map(name).join(', ')})` : '';
  return [`  ✔ ${chosen.length} of ${items.length} selected${without}`];
}

// Several of the items. An item with `required` stays selected.
function interactiveSelect(items, pageSize) {
  return runMenu({
    items, pageSize,
    help: ['Up/Down: move', 'Space: select', 'A: all or none', 'Enter: continue', 'Ctrl+C: cancel'],
    line: item => `[${item.checked ? 'x' : ' '}] ${item.name || item.id}${item.description ? ` - ${item.description}` : ''}`,
    onKey(key, item) {
      if (key === 'space') item.checked = item.required || !item.checked;
      else if (key === 'a') {
        const all = !items.every(entry => entry.checked);
        for (const entry of items) entry.checked = entry.required || all;
      } else if (key === 'return') return { lines: chosenLines(items), value: items };
      return null;
    },
  });
}

// Exactly one of the items; resolves to its id. The current line is the choice.
function interactiveSingleSelect(items) {
  return runMenu({
    items,
    help: ['Up/Down: move', 'Enter: continue', 'Ctrl+C: cancel'],
    line: item => `[${item.checked ? 'x' : ' '}] ${item.name}`,
    onKey(key, item) {
      for (const entry of items) entry.checked = entry === item;
      return key === 'return' ? { lines: [`  ✔ ${item.name}`], value: item.id } : null;
    },
  });
}

module.exports = { interactiveSelect, interactiveSingleSelect };
