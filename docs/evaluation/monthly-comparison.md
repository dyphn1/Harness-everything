# Monthly Comparison

Once a month, compare the last full month with the one before it: what did the work cost, and how much of it was completed? The result is one short table with a comment.

```mermaid
flowchart LR
  T["Token Monitor:<br/>cost and tokens per day"] --> C["Cost per<br/>completed phase"]
  B["Work boards:<br/>completed phases"] --> C
  C --> K["Table, limits<br/>and one conclusion"]
```

## Before the month starts

- **Give every piece of work a card**, in every project on this machine. The cost covers all work, so work without a card makes a phase look more expensive than it was. See [the work board](../state-loop/README.md#the-work-board).
- **Keep [Token Monitor](https://github.com/Javis603/token-monitor) running.** It stores usage per day from the day it is installed. Agents delete their own old session files, so a missing month cannot be rebuilt later.

## Steps

**1. Cost and tokens per month.** Read the archive of Token Monitor without changing it. This is the path on macOS:

```bash
sqlite3 -readonly -header -column \
  "$HOME/Library/Application Support/Token Monitor/session-usage-archive.sqlite" "
  SELECT substr(d.key, 1, 7) AS month,
         count(DISTINCT d.key) AS days,
         round(sum(json_extract(d.value, '\$.session.costUsd')), 1) AS cost_usd,
         round(sum(json_extract(d.value, '\$.session.totalTokens')) / 1e6) AS tokens_millions
  FROM sessions, json_each(entry_json, '\$.days') AS d
  GROUP BY 1 ORDER BY 1;"
```

Check the `days` column first. A month with fewer days than the calendar is incomplete, or there was no work on some days. Do not open the other files in that folder: one of them holds credentials.

**2. Completed phases per month**, over the boards of all projects. Without an installed `harness`, use `npx -y harness-everything@latest` in its place:

```bash
for board in ~/.harness/boards/*/; do
  echo "$board"; HARNESS_BOARD="$board" harness board count
done
```

Add up the rows for the month. Keep the two columns apart: `passed a command` comes from a tool, `confirmed` is a statement by a person or an agent.

**3. Fill in the table and write one conclusion.**

| Month | Days | Cost (USD) | Tokens (millions) | Phases: command | Phases: confirmed | Cost per phase |
| --- | --- | --- | --- | --- | --- | --- |

**Cost per phase** is the cost divided by both kinds of phases together. Leave it empty when there are none. When the share of `confirmed` phases grows, say so: a lower cost that comes from weaker checks is not a saving.

Then answer three questions in a sentence each: what changed, what else changed in that month (a new model, other projects, holidays), and what will be tried next.

## Review the rules in the same sitting

Read the active rules once a month: `memories/repo/memory-index.json` of the project, the lessons from `harness exp list`, and your own memory files.

1. **Conflict:** do two rules ask for opposite things? Ask the owner which one holds, and retire the other.
2. **Out of date:** does a rule name a file, command or version that is gone? Correct or retire it.
3. **Too strict:** does a rule stop something that can be taken back? See [one-way and two-way doors](../overview/philosophy.md#one-way-and-two-way-doors).

## What the numbers cannot show

- **Why something changed.** New models, different tasks and Harness itself change at the same time. A claim about a cause needs [paired runs](../../BENCHMARK_SOP.md).
- **What was paid.** The cost is an estimate at list prices. A subscription costs something else.
- **Quality and size.** A passed check does not say how good or how large the work was. Read the cost per phase together with the total cost of the month.
- **Work across the end of a month.** Cost counts on the day it was spent, and a phase counts once, in the month it first passed. A phase that starts in January and passes in February puts its cost and its result in different months.

## The first comparison

It is planned for early February 2027 and compares January 2027 with December 2026.

- **January** uses completed phases.
- **December** has almost no cards, so it uses the number of merged pull requests of this repository instead. That is a **substitute**: it covers one project, while the cost covers all of them. The two months must not be read as the same measure.
- Usage per day exists only since 2026-11-24, so November is not a full month.
