'use strict';

// Fact predicates: the only way a step can count as done. Each returns true, false or
// 'unobserved'. 'unobserved' means the facts needed do not exist in this run (for example, the
// host never ran the recorder); it is never read as true.

function evaluatePredicate(name, { window, run }) {
  switch (name) {
    case 'wrote-files':
      return window.writes > 0;
    case 'no-writes':
      return window.writes === 0;
    case 'check-ran':
      return window.checks.length > 0;
    case 'commit-made':
      // A commit made in this step, or one that already covers the newest change (decision 82:
      // the design's "a commit covers this change"; an agent that committed while implementing
      // should not have to skip the commit step).
      return window.commits.some(commit => commit.ok) || (run.commitsAfterLastWrite || []).some(commit => commit.ok);
    case 'check-passed-on-latest-tree': {
      // Look across the run, not only the step window: verification is about the final content.
      const after = run.checksAfterLastWrite;
      if (!after.length) return false;
      const newest = after[after.length - 1];
      if (!newest.ok) return false;
      return newest.tree ? true : 'unobserved';
    }
    case 'independent-review': {
      if (!window.verdicts.length) return false;
      const newest = window.verdicts[window.verdicts.length - 1];
      return newest.independent && newest.verdict === 'approve';
    }
    default:
      throw new Error(`unknown predicate ${name}`);
  }
}

function evaluateAll(names, context) {
  const results = {};
  for (const name of names) results[name] = evaluatePredicate(name, context);
  const values = Object.values(results);
  const verdict = values.every(value => value === true) ? true : values.some(value => value === false) ? false : 'unobserved';
  return { results, verdict };
}

module.exports = { evaluatePredicate, evaluateAll };
