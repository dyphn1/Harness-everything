'use strict';

// Stubs in Harness OS fail loudly. A stub that silently returned a default would look like a
// working component in a replay or a gate, which is exactly the "declared, not proven" failure
// this architecture exists to remove. Every stub names the phase that will implement it.

class NotImplementedError extends Error {
  constructor(feature, phase) {
    super(`harness-os: ${feature} is not implemented yet (planned for phase ${phase}; see harness-os/ROADMAP.md)`);
    this.name = 'NotImplementedError';
    this.code = 'HOS_NOT_IMPLEMENTED';
    this.feature = feature;
    this.phase = phase;
  }
}

class ContractError extends Error {
  constructor(message, details = []) {
    super(details.length ? `${message}: ${details.join('; ')}` : message);
    this.name = 'ContractError';
    this.code = 'HOS_CONTRACT';
    this.details = details;
  }
}

function notImplemented(feature, phase) {
  throw new NotImplementedError(feature, phase);
}

module.exports = { NotImplementedError, ContractError, notImplemented };
