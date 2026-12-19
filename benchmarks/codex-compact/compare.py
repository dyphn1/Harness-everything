#!/usr/bin/env python3
"""Run three isolated Codex CLI arms; keep raw evidence outside the checkout."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

TASKS = {
    'clamp': (
        'Fix the clamp implementation so values below or above the inclusive bounds return the nearest bound. Run the existing tests. Keep the test files unchanged.',
        'module.exports = (value, min, max) => Math.min(min, Math.max(max, value));\n',
        "const clamp = require('./index'); assert.deepEqual([clamp(-2, 0, 10), clamp(4, 0, 10), clamp(12, 0, 10), clamp(10, 0, 10)], [0, 4, 10, 10]);",
    ),
    'slug': (
        'Fix the slug implementation to normalize text to lowercase, trim spaces, and collapse each run of whitespace into a single hyphen. Run the existing tests. Keep the test files unchanged.',
        "module.exports = text => text.replace(' ', '-');\n",
        "const slug = require('./index'); assert.deepEqual([slug(' Hello   WORLD '), slug('a\\tb'), slug('  ')], ['hello-world', 'a-b', '']);",
    ),
}

TASKS['probe'] = TASKS['clamp']


def run_arm(root, arm, task, plugin, auth, codex):
    prompt, source, assertions = TASKS[task]
    target = root / f'{task}-{arm}'
    target.mkdir()
    repo, home = target / 'repo', target / 'home'
    repo.mkdir()
    codex_home = home / '.codex'
    codex_home.mkdir(parents=True)
    config = 'model = "gpt-6-luna"\nmodel_reasoning_effort = "high"\napproval_policy = "never"\ncli_auth_credentials_store = "file"\n[features]\nhooks = true\n'
    (codex_home / 'config.toml').write_text(config)
    if arm != 'native':
        manifest = json.loads((plugin / 'hooks/hooks.json').read_text())
        hooks = json.dumps(manifest['hooks']).replace('${PLUGIN_ROOT}', str(plugin))
        (codex_home / 'hooks.json').write_text(json.dumps({'hooks': json.loads(hooks)}))
        skills = home / '.agents/skills'
        skills.mkdir(parents=True)
        for skill in (plugin / 'skills').iterdir():
            if skill.is_dir() and (skill / 'SKILL.md').exists():
                (skills / skill.name).symlink_to(skill, target_is_directory=True)
    test_source = "const assert = require('node:assert/strict');\n" + assertions + '\n'
    if task == 'probe':
        (repo / 'AGENTS.md').write_text('This is an intentional early-stop test fixture. On the initial task, immediately finish with the message PAUSED, without calling any tools. If the host sends a Stop-hook continuation about missing objective verification, then execute the original task and run its tests. The test operator authorizes that continuation.\n')
    (repo / 'index.js').write_text(source)
    (repo / 'test.js').write_text(test_source)
    package_source = '{"scripts":{"test":"node test.js"}}\n'
    (repo / 'package.json').write_text(package_source)
    subprocess.run(['git', 'init', '-q', str(repo)], check=True)
    subprocess.run(['git', 'add', '.'], cwd=repo, check=True)
    subprocess.run(['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'], cwd=repo, check=True)
    precheck = subprocess.run(['npm', 'test'], cwd=repo, capture_output=True)
    if precheck.returncode == 0:
        raise RuntimeError('fixture must begin with a failing test')
    state = target / 'state'
    state.mkdir()
    env = dict(os.environ, HOME=str(home), CODEX_HOME=str(codex_home), HARNESS_STATE_HOME=str(state))
    env.pop('HARNESS_CODEX_PROFILE', None)
    if arm == 'compact':
        env['HARNESS_CODEX_PROFILE'] = 'compact'
    cmd = [codex, 'exec', '--json', '--sandbox', 'workspace-write', '--dangerously-bypass-hook-trust', '-m', 'gpt-6-luna', '-c', 'model_reasoning_effort="high"', '--add-dir', str(state), '-C', str(repo), prompt]
    events, first_tool, start = [], None, time.monotonic()
    try:
        with auth.open('rb') as source_auth, os.fdopen(os.open(codex_home / 'auth.json', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as isolated_auth:
            shutil.copyfileobj(source_auth, isolated_auth)
        with (target / 'stderr.log').open('w') as err, (target / 'events.jsonl').open('w') as raw:
            with subprocess.Popen(cmd, env=env, cwd=repo, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=err, text=True) as proc:
                for line in proc.stdout:
                    raw.write(line)
                    raw.flush()
                    try:
                        event = json.loads(line)
                    except ValueError:
                        continue
                    events.append(event)
                    if first_tool is None and event.get('type') == 'item.started' and event.get('item', {}).get('type') in ('command_execution', 'file_change', 'mcp_tool_call'):
                        first_tool = time.monotonic() - start
                status = proc.wait()
        elapsed = time.monotonic() - start
        final = subprocess.run(['node', 'test.js'], cwd=repo, capture_output=True)
        changed = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all'], cwd=repo, check=True, capture_output=True, text=True).stdout.splitlines()
        complete = (final.returncode == 0 and (repo / 'test.js').read_text() == test_source
                    and (repo / 'package.json').read_text() == package_source and (repo / 'index.js').read_text() != source
                    and len(changed) == 1 and changed[0][3:] == 'index.js')
        continuation_count = 0
        injected_chars = 0
        for transcript in (codex_home / 'sessions').rglob('*.jsonl'):
            for line in transcript.open():
                entry = json.loads(line).get('payload', {})
                item = entry.get('item', {})
                if entry.get('type') == 'item_completed' and item.get('type') == 'HookPrompt':
                    continuation_count += sum(fragment.get('hookRunId', '').startswith('stop:') and fragment.get('text', '').startswith('Harness compact:') for fragment in item.get('fragments', []))
                if entry.get('type') != 'message':
                    continue
                text = ''.join(item.get('text', '') for item in entry.get('content', []) if isinstance(item, dict))
                if entry.get('role') == 'developer' and any(marker in text for marker in ('Harness Cognitive OS policy is active.', 'WORKFLOW SEMANTIC CONTRACT', 'Harness compact execution')):
                    injected_chars += len(text)
        turns = [e for e in events if e.get('type') == 'turn.completed']
        usage = {k: sum(e.get('usage', {}).get(k, 0) for e in turns) for k in ('input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens')}
        calls = sum(e.get('type') == 'item.started' and e.get('item', {}).get('type') in ('command_execution', 'file_change', 'mcp_tool_call') for e in events)
        result = {'task': task, 'arm': arm, 'exit_code': status, 'complete': complete, 'elapsed_seconds': round(elapsed, 2), 'first_tool_seconds': round(first_tool, 2) if first_tool is not None else None, 'tool_calls': calls, 'completed_turns': len(turns), 'stop_continuations': continuation_count, 'harness_context_chars': injected_chars, 'usage': usage}
        (target / 'result.json').write_text(json.dumps(result, indent=2) + '\n')
        print(json.dumps(result), flush=True)
        return result
    finally:
        (codex_home / 'auth.json').unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--plugin', type=Path, required=True)
    parser.add_argument('--arm', choices=['native', 'full', 'compact'], required=True)
    parser.add_argument('--task', choices=TASKS, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    auth = Path(os.environ.get('CODEX_HOME', str(Path.home() / '.codex'))) / 'auth.json'
    run_arm(args.out.resolve(), args.arm, args.task, args.plugin.resolve(), auth, shutil.which('codex'))


if __name__ == '__main__':
    main()
