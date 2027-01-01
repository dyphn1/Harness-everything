'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { writtenFiles } = require('../lib/shell-writes');

// Windows puts the drive in front of an absolute path; it is taken off again, so that the lists read the same.
const drive = path.parse(path.resolve('/')).root.slice(0, -1);
const files = command => writtenFiles(command, path.resolve('/repo')).map(file => file.slice(drive.length).replaceAll('\\', '/'));

test('finds plain output redirects, tee targets and sed in-place files', () => {
  for (const command of [
    'cat > a', 'cat >> a', 'cat >| a', 'cat 1> a', 'cat &> a', 'cat &>> a',
    'tee a b', 'tee -a a', 'sed -i s/x/y/ a', 'sed -i.bak s/x/y/ a',
    'sed -E -i s/x/y/ a', 'sed --in-place s/x/y/ a', "sed -i '' s/x/y/ a",
  ]) assert.deepEqual(files(command), command.startsWith('tee ') && !command.includes('-a') ? ['/repo/a', '/repo/b'] : ['/repo/a'], command);
});

test('keeps spaces and absolute paths', () => {
  assert.deepEqual(files('cat > "dir/a b"'), ['/repo/dir/a b']);
  assert.deepEqual(files('tee /tmp/a'), ['/tmp/a']);
});

test('ignores reads, error redirects and protected command text', () => {
  for (const command of [
    'cat a', 'grep x a', 'sed -n 1p a', 'cat 2> a', 'cat < a', 'echo \'cat > a\'',
    "cat <<'EOF'\na\nEOF", 'printf x > /dev/null',
  ]) assert.deepEqual(files(command), [], command);
});

test('follows a literal cd and drops relative targets after an unreadable cd', () => {
  assert.deepEqual(files('cd sub && cat > a'), ['/repo/sub/a']);
  assert.deepEqual(files('cd "$PLACE"; cat > a'), []);
  assert.deepEqual(files('cd "$PLACE"; cat > /tmp/a'), ['/tmp/a']);
  assert.deepEqual(files('(cd sub); cat > a'), []);
});

test('reads each line as a command of its own', () => {
  assert.deepEqual(files('tee log\ncat a'), ['/repo/log']);
  assert.deepEqual(files('sed -i s/x/y/ a\nnpm run budget'), ['/repo/a']);
  assert.deepEqual(files('npm test\ncd sub\ncat > a'), ['/repo/sub/a']);
  assert.deepEqual(files("cat > a <<'EOF'\ntext\nEOF\ncat b"), ['/repo/a']);
});

test('finds a target without a space before it, in brackets, and with joined sed options', () => {
  for (const command of ['cat>a', "cat<<'EOF'>a\nx\nEOF", '(cat > a)', 'sed -Ei s/x/y/ a', 'sed -i -e s/x/y/ -e s/a/b/ a', 'grep cd b; cat > a', 'tee a < b', 'cat b 2>&1 | tee a > /dev/null',
    'echo v2>a', 'cat b 2>c >a', 'sed -i -es/x/y/ a', 'sed -i -e s/x/y/ --file b a', 'sed -i --expression s/x/y/ a'])
    assert.deepEqual(files(command), ['/repo/a'], command);
  for (const command of ['cat a 2>b', 'cat a >&2', 'cat a 2>&1', 'sed --expression=s/i/j/ a', 'sed -n -e s/-i/x/p a', 'pushd sub; cat > a'])
    assert.deepEqual(files(command), [], command);
});

test('skips dynamic targets and handles large heredocs and lines quickly', () => {
  assert.deepEqual(files('cat > "$OUT"'), []);
  const heredoc = `cat > a <<'EOF'\n${'x'.repeat(60_000)}\nEOF`;
  const line = `echo ${'x'.repeat(60_000)} > a`;
  for (const command of [heredoc, line]) {
    const start = performance.now();
    assert.deepEqual(files(command), ['/repo/a']);
    assert.ok(performance.now() - start < 1000, `60 KB input took ${(performance.now() - start).toFixed(1)} ms`);
  }
});
