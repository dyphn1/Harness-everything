'use strict';

// Step windows of a recorded run: which step was active when each fact happened. Shared by the
// nightly loop and the orphan-skill report so both attribute skills to steps the same way.

function routedSop(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i].kind === 'route') return events[i].sop && events[i].sop !== 'none' ? events[i].sop : null;
  }
  return null;
}

// [{ step, stepType, skills: Set, disposition }]. A window opens at step.enter and closes at the
// matching step.exit (or the next step.enter / run end).
function stepWindows(events) {
  const windows = [];
  let open = null;
  for (const event of events) {
    if (event.kind === 'step.enter') {
      open = { step: event.step, stepType: event.stepType, skills: new Set(), disposition: null };
      windows.push(open);
    } else if (event.kind === 'tool.skill' && open) {
      open.skills.add(event.name);
    } else if (event.kind === 'step.exit' && open && open.step === event.step) {
      open.disposition = event.disposition;
      open = null;
    }
  }
  return windows;
}

module.exports = { routedSop, stepWindows };
