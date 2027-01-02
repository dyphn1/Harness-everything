# Perf Iterate

Loaded by a `perf-change` step: make something that already works faster, without changing what it does. It extends `solo-iterate`; the order, the ideas and the tools are yours. Two things are not: **behaviour stays the same**, and **a change stays only with a measured gain**.

```mermaid
flowchart TD
  Q{"Hot? often x cost,<br/>or someone waits for it"} -- no --> S["Simple fix, no perf-change step"]
  Q -- yes --> B["Freeze the inputs, the behaviour check,<br/>the number of runs, the smallest useful gain"]
  B --> F["Limit: part, now, floor, gap"]
  F --> T["Take the part that the wait depends on,<br/>remove its cause"]
  T --> C{"perf-compare.js"}
  C -- gain --> W{"Worth its price?"}
  W -- yes --> K["Keep, commit, profile again"] --> F
  W -- no --> R
  C -- "no-gain / worse" --> R["Revert, write down why"] --> F
  F -- "every gap closed or explained" --> E["Compare the whole with the first version,<br/>run all checks"]
```

## 1. Is it hot?

- **Use it** when a number shows the cost: runs per day x time per run, growth with the input, or a person or agent that waits for it each time.
- **Do not use it** for a cold path, a small bug fix, or code that is not correct yet. Fix those simply.
- No number yet: measure first. A guess about what is slow is not a reason.

## 2. Freeze the yardstick

- **Time:** one command that runs the real path. Choose a few inputs that differ **in kind**: small and large, first and later, the plain case and the odd one, an old state with a lot in it.
- **Behaviour:** one check that the results are the same: output, stored files, decisions, errors. Note which tests fail already, with their messages.
- **Noise:** run `perf-compare.js` without `--after`. It measures the version against itself and prints the smallest change that this many runs can see. Choose `-n` from it, and the smallest gain that is useful to you.
- All of it is fixed before the first change. An input may be **added** later, named in the log and measured on the first version too. None is replaced or dropped.

## 3. Work out the limit

Write down where the time goes, from a profile, and what each part cannot go below:

| Part | Now | Floor | Best seen | Gap |
| --- | --- | --- | --- | --- |
| one process start | 40 ms | 18 ms (empty process, measured) | 28 ms (one module less) | 22 ms |

- The floor is what the **requirement** needs, measured on this machine: an empty process, bytes over bandwidth, one round trip, one pass over the data, the frame time. Measure what the platform itself costs, such as loading a standard module.
- `Best seen` is the best result of any experiment, also of one that you cannot keep. Real work never reaches an empty process.
- Ask first whether the part is needed at all. Its floor can be zero.
- **Parts one after another:** work on the largest gap. **Parts at the same time:** only the slowest counts. Look at the order again after each kept change.

## 4. Fix the cause

**A crutch hides the cost instead of removing it.** Test: is the work still as slow on a miss, on the first run or with larger input? Then it is a crutch.

| Crutch | It is fine when |
| --- | --- |
| Cache that outlives the run | the work below it is at its floor or not ours to change, the rule that makes an entry stale has a test, and the uncached time is reported next to the cached one |
| Timeout, cap, limit, sampling, skipping | it is a safety rail or a product decision that someone made; never counted as speed |
| Moving work to the background or to another step | the total is reported too, and nobody waits for it later |
| More processes or threads | the total processor time and memory are reported too |
| An own version of something trusted (hashing, parsing, how git finds a repository) | the owner said yes to that part, with its gain as a number of its own |

Not a crutch: asking once instead of nine times within one run, loading only what this path uses, a better algorithm, less data, one call for many items.

## 5. Keep only what is measured

Run each change against the version before it:

```bash
node "<this-skill-dir>/scripts/perf-compare.js" --name "<the change>" --before "<command, old version>" --after "<command, new version>" --log perf-log.jsonl
```

- The script runs both in turns, and **the script** gives the verdict: `gain`, `no-gain` or `worse`. Do not write the numbers or the verdict yourself.
- **Without `gain` nothing stays. With `gain` it may still go:** when it is below the smallest useful gain, or costs more in code and risk than it saves. Write down which.
- Each kept change passes the behaviour check and is a commit of its own. A change that is only tidier is not part of this step.
- **Causes that share one cost are one change.** Three users of one slow module save nothing until the last one is gone. Say so in the name.
- **`no-gain` can mean "not now".** If the part was not the slowest, note it and try again when it is.
- More runs after a close result: log both, and keep the larger number for all that follow.
- Add `--metric stdout` when the command prints its own time as the last line.

## 6. When it ends

The first version that works is not the end. End when **every gap in the table is closed or has a reason**, each with its evidence:

- `floor`: the part is at its floor, within the noise;
- `tried`: the attempts are in the log with `no-gain` or `worse`;
- `constraint`: a decision, a contract or a safety rule needs it; name it. The owner can change it, you cannot;
- `cost`: the remaining gain is smaller than the complexity it adds; give both.

Then compare the finished version with the **first** one, on every input. The sum of the single gains is not evidence. Run all checks of the repository, not only those of the last change, and compare the messages of tests that failed before, since an old failure can hide a new one. Where a mistake is costly, such as a permission gate, somebody else repeats both with cases that the author has not seen.

## 7. Report

Before, after and floor with their spread; kept, dropped and reverted changes; the reasons for the gaps that are left; own versions of trusted parts, each with its gain; what was not measured (other systems, cold start, larger input).

---

The idea comes from a prompt by Lauren Tan (@poteto, 2027-01-01): fix root causes, treat caches and limits as a crutch until the code is fast, push hot paths to the limit of the hardware and keep only measured gains.
