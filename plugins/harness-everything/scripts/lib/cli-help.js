'use strict';
// The help of the public command. One entry holds the line in `harness --help` and the text of `harness <command> --help`.

const INSTALL_OPTIONS = `Options:
  --claude, --codex, --agy, --opencode
                  Install the user plugin for all projects
  --cursor, --copilot, --continue, --hermes
                  The hosts to set up. Without one, Harness looks at the project
  --local         Use project rules, skills or hooks instead of a plugin
  --dry-run       Preview a plugin installation
  --all           All direct installer hosts
  -g, --global    Install in your home folder instead of this project
  -y, --yes       Ask nothing
  --skill <name>  Only this skill and the core; can be repeated
  --no-skills     Set up the hosts without copying skills
  --symlink       Link every host to one copy of the skills; stop when a link fails
  --copy          Give every host its own copy
                  Without the two: link, and copy when a link is not possible`;

const GROUPS = [
  ['Set up', [
    ['install', '[options]', 'Install plugins, hooks, rules and skills', `Without options in a terminal, a menu asks for the hosts, skills and place.\n\n${INSTALL_OPTIONS}`],
    ['add', '[skills...]', 'Install single skills (also: skill, skills)', `Without a name it lists them. A skill goes to the hosts that this project already uses. To choose the
host: harness install --claude --skill <name>

Options:
  -g, --global    Install in ~/.agents/skills in your home folder
  -y, --yes       Ask nothing
  --symlink, --copy
                  As for harness install`],
    ['verify-install', '[options]', 'Check that the installed files are complete and current', `Options:
  --global           Check your home folder instead of this project
  --root <folder>    Check another project
  --manifest <file>  Check one manifest`],
    ['uninstall', '[options]', 'Remove what Harness installed; your own content stays', `Without options in a terminal, a menu asks what to remove.

Options:
  --local         Hooks and rules of this project
  --skills        Skills
  -g, --global    Hooks and rules in your home folder; with --skills, its skills and not those here
  -y, --yes       Ask nothing: this project and its skills; your home folder only with --global`],
    ['update', '[options]', 'Update or repair installed hosts', `Checks your home folder and the current project. Select a host to install a missing plugin.
  --host <name>   claude, codex, agy, opencode, cursor, copilot, continue or hermes
  --local, --global  Limit a rules host to one scope
  --dry-run       Show the plan without making changes
  -y, --yes       Approve the listed removals and replacements
  --json          Print the plan and result as JSON
Review the plan before using --yes in a script.`],
    ['plugin-sync', '[options]', 'Install or update the plugin on Claude Code, Codex, Antigravity (agy)', null],
    ['codex-hooks', '<install|status|uninstall>', 'Hooks in the Codex user settings, when the plugin hooks do not run', `Trust the hooks in Codex with /hooks afterwards. Trust one set only: these or the ones of
the plugin. With both, every hook runs twice.

Options:
  --codex-home <path>          Another Codex folder
  --allow-unreleased-source    Install from a checkout that is not a release
  --remove-legacy-tier-router  install only: remove the router entry of old versions`],
    ['doctor', '', 'Find old names, missing hook files and version gaps', 'Reports only, and names the command that fixes each finding.'],
  ]],
  ['Daily work', [
    ['sense', '[--json]', 'Show the environment and the lessons that apply here', ''],
    ['next', '"<request>"', 'Show how Harness would route a request', 'For hosts without hooks. With hooks, the agent receives this by itself.'],
    ['verify', '[-- <command>]', 'Run the checks of this project, or record one command', `  harness verify                Run the declared checks, or lint and test of each package
                                here, also in submodules
  harness verify -- <command>   Run one command and record its result
  harness verify --item <id>    Run the accept command of a card and record it`],
    ['board', '<command>', 'Work board of this repository', `Kept in ~/.harness, not in the repository.

  init [--overview "<text>"] [--force]
  add <id> --json <file|->      Fields: id, title, owner, write_set, and accept or check
  show [--json]                 All cards
  view <id>                     One card
  next [--json]                 The next step
  done <id>                     Exit 0 when the card is done
  confirm <id> --what "<text>" --evidence "<text>" --by "<name>"
  count [--json]                Completed cards of each month`],
    ['exp', '<command>', 'Stored lessons', `  list [--drafts] [--all]
  approve <id> [--machine|--repo] [--witness "<text>"] [--text "<text>"]
  reject <id>
  stale <id> [--reason "<text>"]`],
  ]],
  ['Git and several agents', [
    ['worktree', '<branch>', 'Create a linked worktree and set it up', `Starts from the default branch of origin. Runs the package script worktree:setup, or the
locked install.

Options:
  --from <ref>     Start from another commit
  --path <folder>  Another place than .worktrees/<branch>`],
    ['push', '', 'Run the gate, push this branch and compare the commit', 'The gate is the package script push:gate; without that script, it says so and pushes.\nNever forces, never pushes the default branch.'],
    ['pr-wait', '<number>', 'Wait for the checks of a pull request', `Starts jobs again that never got a runner. Stops at a real failure or a conflict.

Options:
  --repo <owner/name>  Another repository
  --except <check>     Do not wait for a check that a person has to pass; can be repeated. With
                       the same name in two workflows: "<workflow> / <check>". A name
                       that fits more than one check is refused
  --minutes <n>        Give up after this time (90)
  --interval <n>       Seconds between two looks (60)`],
    ['dispatch', '--runner <codex|opencode|agy> ...', 'Hand a task to Codex, OpenCode or Antigravity and collect the report', `Needed:
  --runner <codex|opencode|agy>
  --model <id>
  --card <file>        The task as Markdown: what, which files, which check
  --worktree <folder>  Where the worker changes files: a Git project or one of its worktrees
  --scratch <folder>   Absolute path for its temporary files, outside every repository
  --report <file>      Where the report goes

Options:
  --effort <low|medium|high|xhigh>
  --dry-run            Check everything and start nothing
  --json

  harness dispatch lint --runner <runner> --card <file>    Check a task file
  harness dispatch explain <runner>                        What this runner can and cannot do`],
    ['report', 'write|check ...', 'Write or check the report of a worker', `  write --output <file> --status <DONE|BLOCKED|exit code> --body-file <file> [--reason <text>]
  check --file <file>`],
    ['wait', '--pid <n> | --file <path>', 'Wait until a process has ended or a file is there', `Options:
  --contains <text>  The file must hold this text
  --minutes <n>      Give up after this time (60)

Let the job write the file as its last step:  <command>; echo "exit $?" > done.txt`],
    ['ps', '<text>', 'Find processes without showing their command line', 'Prints number, age and program name only, because command lines can hold keys.'],
  ]],
  ['Harness itself', [
    ['self-regression', '', 'Run the tests of Harness, in a clone of its repository (also: test)', 'Takes several minutes.'],
    ['version', '', 'Show the version', ''],
  ]],
];

const ALIASES = { skill: 'add', skills: 'add', test: 'self-regression' };
const COMMANDS = new Map(GROUPS.flatMap(([, commands]) => commands.map(entry => [entry[0], entry])));

function overview() {
  const groups = GROUPS.map(([title, commands]) =>
    `${title}:\n${commands.map(([name, , summary]) => `  ${name.padEnd(17)}${summary}`).join('\n')}`);
  return `Harness Everything: behaviour and orchestration for AI coding agents

Usage: harness <command> [options]
       npx harness-everything <command> [options]
       npx.cmd harness-everything <command> [options]    (Windows PowerShell)

${groups.join('\n\n')}

Options: --help, -h    Show this help, or explain one command: harness <command> --help
         --version, -v    Show the version`;
}

function commandHelp(command) {
  const [name, args, summary, details] = COMMANDS.get(ALIASES[command] || command);
  if (details === null) return null; // The script explains itself.
  return [`Usage: harness ${[name, args].filter(Boolean).join(' ')}`, '', `${summary}.`, ...(details ? ['', details] : [])].join('\n');
}

const knows = command => COMMANDS.has(ALIASES[command] || command);

module.exports = { overview, commandHelp, knows };
