# TDD Scoring Standard

This model turns each source requirement into auditable evidence. The authoritative source remains the contract even when it appears wrong. Record a suspected documentation problem as `SOURCE_DEFECT`; record disagreement between traced sources as `SOURCE_CONFLICT`. Never reinterpret either into a passing implementation. If no authoritative source exists, use `INFERRED` and state the inference basis.

Before declaring either outcome, `sourceEvidence` quotes the exact conflicting assertions, names each declared source by path, and compares each `expected` value with the `observed` value from the run. A `SOURCE_CONFLICT` needs at least two distinct sources whose expected values disagree about the same `subject` — the contract target each quoted assertion constrains, written as it appears in the quote (`list.head` is not `list.head.value`). Unequal expectations about unrelated targets are not a conflict. If the quoted expectations agree and the run still fails, the mismatch is in the implementation: record `NON_CONFORMANT`, not `SOURCE_CONFLICT`. Each `expected` must match a mechanically readable literal in the quoted assertion (`toEqual`, `toStrictEqual`, `toBe`, or `assert.*` with a JSON or single-quoted literal); otherwise the claim is marked `REVIEWER_REQUIRED` and the gate does not treat it as an established disagreement. `VERIFIED` applies only to a `SOURCE_CONFLICT` whose two quoted literals disagree. A `SOURCE_DEFECT` is always `REVIEWER_REQUIRED`, because a mismatch with the observed value does not prove the source is wrong; the implementation may be the one at fault.

## Profile contract

In a full scored report, every requirement declares exactly one `testProfile`: `unit` or `integration`. The selected profile defines applicable case classes; common scoring and source rules do not make every test use identical evidence. When the report is N/A, select suitable unit or integration evidence in the existing acceptance/evidence text without adding a schema field.

## Select verification before RED

Start from user/source acceptance and the selected workflow. Decide whether a full scored report is explicitly required before RED: an explicit user, source, or workflow requirement makes scoring required; otherwise put `Full scored report — N/A because <reason>` in the existing acceptance/evidence text or stage `passCondition`, and attach the correlated check evidence. Do not add a disposition field or advisory scoring route. This report N/A does not change acceptance, remove a required binding, or make a required check optional. If scoring is selected, all applicable checks must pass and the score must be 100%.

### Evidence disposition

Use these terms in the existing evidence and acceptance prose; they do not add gate statuses or schema fields:

- **Verified:** every required acceptance condition and gate passed for the stated scope. Name that scope and any residual behavior that remains unchecked.
- **Failed:** an executed required check or regression falsified its acceptance condition. Preserve the failing case and output as the blocking evidence.
- **Unchecked:** required evidence is missing, unrun, or prevented by setup failure. A setup failure is not a behavioral RED and cannot support verified completion.

A required gate that is absent or unrun, or any failing required check or regression, precludes verified PASS. Preserve the blocking reason and its evidence; do not weaken the requirement or change an assertion to make a failing result pass. A changed assertion does not establish recovery for the original case. Only a passing rerun of the same case with the same criterion and assertion can support recovery, and only when every other applicable obligation also passes.

Keep the gate's check statuses at its existing `PASS`, `FAIL`, `SKIPPED`, or reasoned `N/A` values. A reason that the full scored report is not applicable belongs in the existing acceptance/evidence prose; it is not a new gate status and does not mark any required check as passed.

| Case | Sufficient evidence and obligation |
| --- | --- |
| Simple behavior: a given input changes one specified output from old value to new value | A focused RED → GREEN check suffices only if it exercises and demonstrates the entire acceptance condition. The full scored report may be reasoned N/A; any explicit source/user requirement still controls. |
| Small high-risk authorization fix: with permissions `{read, write}` and credential states `{missing, expired, valid matching, valid wrong-tenant}`, return protected data only for a valid matching credential with the required permission | Cover all eight matrix cells and keep the allowed control; add security review or broader probes as useful tactics. If the source requires a scored report, score all applicable checks at 100%; otherwise report N/A without weakening the authorization rule. Finite tests establish only the named matrix, not every possible system behavior. |
| Integration: one request must persist one record and emit one event | Run identical input in equivalent clean state at least twice, recording state, events, logs, and calls. If using the scored integration profile, determinism is required and cannot be N/A, and every applicable check must pass at 100%. If the report is N/A, keep the repeated-run evidence and state what the runs do not cover. |
| Docs-only, no testable behavior | No `tdd` binding is needed for the docs-only step; if the wording exposes new testable behavior, that becomes a separate behavior-change step with required `tdd`. No behavioral RED/GREEN or quality score is fabricated; mark the full report N/A with that reason and run applicable documentation/reference checks. |

### Acceptance and evidence examples

- **Simple flip, report N/A:** acceptance says input `x` changes output `off` to `on`. A focused test demonstrates that complete condition; record the report N/A reason in existing acceptance/evidence text. `tdd` and required verification remain bound.
- **Same task, source requires a report:** keep the same acceptance and focused flip, then score every applicable condition. A missing applicable check is not a pass; the report must reach 100%.
- **Finite invariant, sampled pass with one missing case:** acceptance covers all six declared enum values. Five passing samples leave one required case unverified, so neither a 100% score nor verified completion is allowed. Add the missing case or provide a full proof.

The Fable mapping is `behavior-change` → required `tdd` and `verification` → required `verification-loop`. Put acceptance in existing requirement text or `passCondition`, and correlated evidence in the existing evidence/check record. A report N/A is not a binding exemption or `not-needed` disposition.

- `unit`: follow [unit testing](unit-testing.md). Integration determinism is N/A with a written reason.
- `integration`: follow [integration testing](integration-testing.md). Determinism is mandatory and cannot be declared N/A.

When one task needs both profiles, split it into separate requirement records so each result remains measurable.

## Workflow

Choose one path before RED based on whether a full scored report is explicitly required:

### Unscored path (full scored report N/A)

Use this path when no user, source, or workflow requirement asks for a full scored report. Do not create evidence JSON or invoke `quality-gate.js`.

1. Keep the required `tdd` and verification bindings in place; record `Full scored report — N/A because <reason>` in existing acceptance/evidence text or the stage `passCondition`.
2. Derive observable acceptance criteria from the authoritative source (or record `INFERRED` with its basis), and cover every required condition in full — including complete finite case sets, boundaries, invariants, schemas, and relevant regressions.
3. For missing/incorrect behavior, record meaningful RED then identical-case GREEN. For integration behavior, run identical input in clean equivalent state at least twice and compare observable outputs and side effects.
4. Distinguish **Verified**, **Failed**, and **Unchecked** in the existing evidence text, naming verified scope and residual limits. Any missing finite case, unrun required check, setup failure, or failing regression precludes verified completion.

### Full scored-report path (when explicitly required)

Use this path (and the schema, scoring, and gate self-check sections below) only when a user, source, or workflow explicitly requires a full scored report:

1. Give every source requirement a stable `requirementId`, select its `testProfile`, and record the exact source path and section.
2. Use that profile to declare each applicable equivalence partition, field check, error path, and unexpected-input class before implementation.
3. RED: execute the source-backed tests and retain their evidence location.
4. GREEN/REFACTOR: update each check to `PASS`, `FAIL`, `SKIPPED`, or reasoned `N/A`.
5. For integration behavior, run identical input in clean equivalent state at least twice. Record exit status, error category, output, files, persistent state, events, logs, and external calls.
6. Run the gate and retain its JSON report:

```bash
node "<this-skill-dir>/scripts/quality-gate.js" <evidence.json> --output <report.json>
```

Exit `0` is PASS, `1` is a valid FAIL report, and `2` is malformed input or CLI usage failure. See `<this-skill-dir>/schemas/quality-evidence.schema.json` and `<this-skill-dir>/schemas/quality-report.schema.json`; start from `<this-skill-dir>/fixtures/pass-evidence.json`.

Replace `<this-skill-dir>`, `<evidence.json>`, and `<report.json>` with paths for the installed TDD skill, your evidence, and the report. The `npm run tdd:quality -- ...` alias is available only from the Harness repository checkout; an installed skill has no project-level alias by default.

## Common evidence dimensions (scored-report schema; guide for unscored path)

| Dimension | Declarations and evidence |
| --- | --- |
| Positive parameters | One executed case per supported parameter class, enum, or equivalence partition |
| Negative parameters | One executed case per rejected partition or constraint |
| Input completeness | `required`, `optional`, `omitted`, `empty`, `null`, `min`, `max`, `boundary` |
| Output completeness | `value`, `type`, `schema`, `required-field`, `prohibited-extra-field`, `side-effect` |
| Error handling | `error-type`, `error-code`, `message`, `state-cleanup`, `rollback`, `no-unintended-output` |
| Unexpected input | `malformed`, `unknown`, `extra`, `unsupported`, `out-of-range`, `duplicate`, `wrong-type` |
| Determinism | At least two matching runs with identical input and complete output/side-effect records |
| Source traceability | Every source has an exact path/section, or is explicitly `INFERRED` with a basis |

For an applicable dimension on the full scored-report path, every fixed class must appear; the selected profile decides applicability, and an inapplicable dimension or check must be marked `N/A` with a written reason (omission is a schema/gate failure). On the unscored path, use these dimensions as a checklist for contract-derived evidence without manufacturing JSON entries. On both paths, skipped and flaky tests remain visible and preclude verified PASS.

## Scoring and mandatory gates (full scored-report path)

The evaluator derives raw counts and percentages from individual checks; evidence cannot supply or override an aggregate score.

```text
dimension_percentage = passed_checks / required_checks * 100
weighted_points = sum(dimension_percentage * canonical_weight)
quality_score = weighted_points / sum(applicable_weights)
```

Canonical weights are positive 0.15, negative 0.15, input 0.15, output 0.15, errors 0.15, unexpected 0.10, determinism 0.10, and traceability 0.05. Integration normally applies all weights. Unit excludes reasoned-N/A dimensions and renormalizes the remaining canonical weights; it never invents replacement weights. Reports publish `weights`, `weightedPoints`, `applicableWeight`, every dimension's raw counts/percentage, and the final score so the calculation is reproducible.

A report passes only at 100% and when every applicable dimension executed, every source is traced, no mismatch/conflict exists, input/output/error checks are complete, integration ran at least twice with equivalent normalized results, and no skipped/flaky test exists. `SOURCE_DEFECT` is reported independently and does not excuse `NON_CONFORMANT`.

## Agent self-check (full scored-report path only)

When the full scored-report path is not selected, skip this JSON gate self-check and verify completion against the unscored path above.

1. Copy `<this-skill-dir>/fixtures/pass-evidence.json` and select `unit` or `integration` per requirement.
2. Replace fixture checks with real case IDs and test evidence; use explicit reasoned N/A instead of deleting inapplicable classes.
3. Run `node "<this-skill-dir>/scripts/quality-gate.js" <evidence.json> --output <report.json>`. From the Harness repository checkout, `npm run tdd:quality -- <evidence.json> --output <report.json>` is an equivalent alias.
4. Inspect each requirement score, dimension percentage, mandatory gate, skip/N/A list, and structural error.
5. On the scored path, accept the tests only when exit code is 0, every requirement and aggregate result is `PASS`, and every score is 100. Exit 1 means valid but inadequate evidence; exit 2 means the input cannot be evaluated.

## Deterministic comparison

Object key order is canonicalized; array order remains significant. The same-input rule is strict. A normalization may target only `output.*` or `sideEffects.*`, must exist in every run, and must name the exact authoritative source section that permits volatility. The rule and ignored path remain in the report. Any other mismatch fails.
