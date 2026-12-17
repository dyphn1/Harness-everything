'use strict';

// Harness OS — the v2 architecture skeleton (see README.md and ROADMAP.md).
// Nothing here is wired into the existing runtime; requiring this module has no side effects.

module.exports = {
  ...require('./phases'),
  enums: require('./core/enums'),
  errors: require('./core/errors'),
  schema: require('./core/schema'),
  flags: require('./core/flags'),
  recorder: require('./recorder'),
  controller: require('./controller'),
  replay: require('./replay'),
  gates: require('./gates'),
  evidence: require('./evidence'),
  sop: require('./sop'),
  hosts: require('./hosts'),
  runtime: require('./runtime'),
  models: require('./models'),
  language: require('./language'),
  lab: require('./lab'),
  museum: require('./museum'),
  learning: require('./learning'),
};
