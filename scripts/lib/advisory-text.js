// Prompt-injection guidance for integration paths where Harness cannot prove
// lifecycle-hook enforcement. Single source of truth for advisory blocks.
const fs = require('fs');
const path = require('path');
const { displayPath, setAside } = require('./workspace');
const { isShippedGuidance } = require('./shipped');

const MARKER = "Harness OS Guidance (Advisory)";
// Only a file with this line may be deleted. Its content alone never shows who made it.
const CREATED = '<!-- The Harness installer made this file. Without other content, uninstall removes it. -->';

const route = 'Without injected routing, run `harness next "<summary>"` if available. ' +
  'Otherwise use `npx harness-everything next "<summary>"` online or `npx --offline harness-everything next "<summary>"` offline ' +
  '(`npx.cmd` in PowerShell). If the CLI fails, report it as unavailable and use the installed skill’s `scripts/prompt-route.js` with Node. ' +
  'If no router runs, report the gap and apply the skill’s routing rules before editing.';

const advisoryInstructions = [
  `\n# ${MARKER}`,
  `Harness is an observer/router/reminder layer on this surface. Instruction/advisory delivery describes the mechanism, not semantic optionality; do not treat Harness as a hard scheduler.`,
  ``,
  `## 🚦 ENTRY TRIAGE & SEMANTIC CONTRACT`,
  `For software/project work, load the \`harness-everything\` skill and establish routing context before broad mutation:`,
  `1. MUST route before broad mutation. ${route}`,
  `2. MUST decompose Tier 2/3 work into ordered requirement steps with required/optional knowledge bindings. Load only active-step bindings; required bindings and applicable skill core contracts MUST resolve before the step passes.`,
  `3. Selected-topology required obligations are MUSTs. Implementation tactics MAY adapt; numeric iteration/revision/replan/worker values MAY guide planning but never hard-block.`,
  `4. MUST verify before claiming completion. Tier-3/team broad mutation MUST resolve isolation: linked worktree or explicit degraded fallback.`,
  `5. Use the routing checkpoint only as internal source state for the first Harness Status; do not render a competing progress block.`,
  ``,
  `## 📣 USER-VISIBLE STATUS (MUST)`,
  `For non-trivial software/project work, this semantic communication contract is mandatory even when the host integration itself is instruction-only. Render this Markdown shape:`,
  `### 🚦 Harness Status`,
  ``,
  `- **Current:** <what is being done now>`,
  `- **Read / Evidence:** <one short item inline, or nested bullets when there are multiple items>`,
  `- **Next:** <next intended action>`,
  `- **Risk / Blocked:** <only when materially applicable; omit otherwise>`,
  `Emit it before substantive execution, after a major phase, when direction materially changes, at meaningful long-running phase boundaries, and before final completion. This MUST does not imply a hard runtime lock.`,
  ``,
  `## 🤖 COGNITIVE COMPLIANCE`,
  `- **No universal skill pipeline**: do not force every task through TODO/TDD/team.`,
  `- Agent-initiated approach-reassess may start at a meaningful signal; productive iterations may continue while they yield new evidence or narrow the cause.`,
  `- **Permission boundaries are separate**: explicit host/user approval for destructive or external actions remains authoritative.`,
  `- **Contract strength**: MUST = required semantic obligation; SHOULD = default with evidence-based exception; MAY = optional optimization. Reminder-only mechanics never downgrade MUST.`,
  `- **Verification is evidence, not a cage**: MUST verify before completion claims; host hooks may remind rather than persistently block.`,
  `- **Environment discovery**: MUST establish relevant OS/shell/toolchain/host facts before relying on environment-sensitive behavior.`,
  `- **Memory / experience-review**: durable writes MUST be authorized by the active workflow/session contract and backed by verified reusable evidence.`,
  `- **Editing / commits**: targeted edits SHOULD be preferred; before committing, MUST inspect the staged diff and SHOULD split unrelated concerns.`,
  ``
].join('\n');

function hasHarnessMarker(content) {
  return typeof content === 'string' && content.includes(MARKER);
}

function assertHarnessOwnedOrAbsent(targetFile, label) {
  if (!fs.existsSync(targetFile)) return;
  const content = fs.readFileSync(targetFile, 'utf8');
  if (!hasHarnessMarker(content)) {
    throw new Error(`Refusing to overwrite pre-existing non-Harness ${label}: ${targetFile}`);
  }
}

function injectAdvisoryText(targetFile, header, label) {
  const dir = path.dirname(targetFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(targetFile)) {
    const content = fs.readFileSync(targetFile, 'utf8');
    if (hasHarnessMarker(content)) {
      const blocks = guidanceBlocks(content);
      if (blocks.length === 1) {
        const [start, end] = blocks[0];
        const next = advisoryInstructions.trim().replace(/\n/g, content.includes('\r\n') ? '\r\n' : '\n');
        if (content.slice(start, end) !== next) {
          fs.writeFileSync(targetFile, content.slice(0, start) + next + content.slice(end), 'utf8');
          console.log(`  ✅ Updated the Harness guidance in ${label}`);
        }
      } else {
        console.warn(`  ⚠️ Preserved changed Harness guidance in ${label}: ${targetFile}. Review it by hand.`);
      }
    } else {
      fs.appendFileSync(targetFile, advisoryInstructions, 'utf8');
      console.log(`  ✅ Augmented existing ${label} with Harness guidance (advisory-only)`);
    }
  } else {
    fs.writeFileSync(targetFile, `${header}\n${CREATED}\n${advisoryInstructions}`, 'utf8');
    console.log(`  ✅ Created ${label} with Harness guidance (advisory-only)`);
  }
}

// Every block that is exactly a text we shipped, as [start, end). A changed block is not in the list.
function guidanceBlocks(content) {
  const starts = [...content.matchAll(new RegExp(`^# ${MARKER.replace(/[()]/g, '\\$&')}`, 'gm'))].map(match => match.index);
  return starts.flatMap((start, i) => {
    const part = content.slice(start, starts[i + 1] ?? content.length);
    const last = [...part.matchAll(/^- \*\*(?:Editing \/ commits|Prefer editing)\*\*:[^\r\n]*/gim)].map(match => match.index + match[0].length).find(end => isShippedGuidance(part.slice(0, end)));
    return last === undefined ? [] : [[start, start + last]];
  });
}

function removeAdvisoryText(targetFile) {
  if (!fs.existsSync(targetFile)) return;
  try {
    const content = fs.readFileSync(targetFile, 'utf8');
    if (!content.includes(MARKER)) return;
    const blocks = guidanceBlocks(content);
    let cleanContent = content;
    for (const [start, end] of blocks.reverse()) {
      // The installer put one line break before the guidance and one after it.
      const before = cleanContent.slice(0, start).replace(/\n$/, '');
      const after = cleanContent.slice(end).replace(/^\r?\n/, '');
      cleanContent = before + (after && before && !before.endsWith('\n') ? '\n' : '') + after;
    }
    if (cleanContent.includes(MARKER)) console.warn(`  ⚠️ ${displayPath(targetFile)} has Harness guidance that was changed or is very old. It was left there; please remove it by hand.`);
    if (!blocks.length) return;
    const created = cleanContent.includes(CREATED);
    cleanContent = cleanContent.replace(new RegExp(`${CREATED}\\r?\\n?`), '');
    if (created && /^(?:# (?:Cursor Project Rules|AGENTS\.md|Copilot Instructions|\.hermes\.md))?\s*$/.test(cleanContent)) {
      fs.unlinkSync(targetFile);
      console.log(`  ✅ Removed empty advisory file: ${displayPath(targetFile)}`);
    } else {
      fs.writeFileSync(targetFile, cleanContent, 'utf8');
      console.log(`  ✅ Removed Harness guidance from: ${displayPath(targetFile)}`);
    }
  } catch (e) {
    console.warn(`  ⚠️ Error removing advisory text from ${targetFile}: ${e.message}`);
  }
}

// A file that is ours as a whole. A changed one is set aside, under a name that no host loads.
function writeOwnFile(targetFile, content, label) {
  assertHarnessOwnedOrAbsent(targetFile, label);
  if (fs.existsSync(targetFile) && fs.readFileSync(targetFile, 'utf8') !== content) {
    console.log(`  Kept the previous ${label}: ${displayPath(setAside(targetFile))}`);
  }
  fs.writeFileSync(targetFile, content, 'utf8');
}

function removeOwnFile(targetFile, content, label) {
  if (!fs.existsSync(targetFile)) return;
  const text = fs.readFileSync(targetFile, 'utf8');
  if (!hasHarnessMarker(text)) return;
  if (text !== content) {
    console.warn(`  ⚠️ Kept the ${label}, because it was changed or comes from another version: ${displayPath(targetFile)}. Please remove it by hand.`);
    return;
  }
  fs.unlinkSync(targetFile);
  console.log(`  ✅ Removed ${label}: ${displayPath(targetFile)}`);
}

// The front matter of the rule in every version: these keys, in this order, and nothing else.
const CONTINUE_HEADERS = [/^---\nname: Harness OS Guidance\n(?:alwaysApply: true\n)?description: "Harness OS [^"\n]*"\n(?:alwaysApply: true\n)?---\n$/];

function installContinueRule(targetFile, label) {
  const dir = path.dirname(targetFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  assertHarnessOwnedOrAbsent(targetFile, label);
  if (fs.existsSync(targetFile) && hasHarnessMarker(fs.readFileSync(targetFile, 'utf8'))) return;
  const content = [
    `---`,
    `name: Harness OS Guidance`,
    `alwaysApply: true`,
    `description: "Harness OS routing and workflow guidance (instruction-governed on Continue unless a lifecycle mechanism is independently verified)"`,
    `---`,
    advisoryInstructions.replace(/^\n/, '')
  ].join('\n');
  fs.writeFileSync(targetFile, content, 'utf8');
  console.log(`  ✅ Installed Continue rule file with Harness guidance (advisory-only): ${label}`);
}

function removeContinueRule(targetFile) {
  if (!fs.existsSync(targetFile)) return;
  try {
    const content = fs.readFileSync(targetFile, 'utf8');
    if (hasHarnessMarker(content)) {
      const [block] = guidanceBlocks(content);
      const header = content.slice(0, block?.[0]).replace(/\r\n/g, '\n');
      if (!block || content.slice(block[1]).trim() || !CONTINUE_HEADERS.some(known => known.test(header))) {
        console.warn(`  ⚠️ Kept ${displayPath(targetFile)}: it was changed after the install.`);
        return;
      }
      fs.unlinkSync(targetFile);
      console.log(`  ✅ Removed Harness rule file: ${displayPath(targetFile)}`);
    }
  } catch (e) {
    console.warn(`  ⚠️ Error removing ${targetFile}: ${e.message}`);
  }
}

function buildCopilotGlobalContent() {
  return [
    `---`,
    `description: "Harness OS Guidance (Advisory)"`,
    `applyTo: "**"`,
    `---`,
    `# Copilot Instructions`,
    ``,
    advisoryInstructions.replace(/^\n/, '')
  ].join('\n');
}

function buildCodexGlobalContent() {
  return [
    `---`,
    `description: "Harness OS Guidance - Global custom agent for orchestrating software workflows"`,
    `name: "Harness"`,
    `user-invocable: true`,
    `---`,
    `# AGENTS.md`,
    ``,
    `# ${MARKER}`,
    `This instruction surface cannot be assumed to provide hard lifecycle blocking.`,
    ``,
    `- MUST establish relevant environment/host facts before relying on environment-sensitive behavior.`,
    `- For software/project work, MUST establish routing before broad mutation. ${route}`,
    `- For non-trivial work, MUST render one Markdown \`### 🚦 Harness Status\` with bullet-aligned bold \`Current\`, \`Read / Evidence\`, \`Next\`, and optional \`Risk / Blocked\`; repeat it at major phase/direction boundaries and before final completion.`,
    `- MUST declare required/optional skills and references on ordered steps; load only active bindings and follow applicable skill core contracts before the step passes.`,
    `- Selected-topology required obligations are MUSTs; implementation tactics MAY adapt and numeric planning values MAY guide but never hard-block.`,
    `- Do not impose a universal TODO/TDD/team sequence; use the smallest useful topology plus applicable skills.`,
    `- MUST verify before declaring done; a reminder-only host mechanism does not make verification optional.`,
    `- Tier-3/team broad mutation MUST resolve isolation: verified linked worktree or explicit degraded fallback.`,
    `- Agent-initiated approach-reassess may start at a meaningful signal; productive iterations may continue while they yield new evidence or narrow the cause.`,
    `- Targeted edits SHOULD be preferred; before committing, MUST inspect the staged diff and SHOULD split unrelated concerns.`,
    ``
  ].join('\n');
}

module.exports = {
  MARKER,
  advisoryInstructions,
  hasHarnessMarker,
  guidanceBlocks,
  writeOwnFile,
  removeOwnFile,
  assertHarnessOwnedOrAbsent,
  injectAdvisoryText,
  removeAdvisoryText,
  installContinueRule,
  removeContinueRule,
  buildCopilotGlobalContent,
  buildCodexGlobalContent,
};
