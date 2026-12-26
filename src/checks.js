// Checks for anything people type in. Each one returns the value to store, or
// throws a RuleError with a message for the person who typed it.

import { RuleError } from './rules.js';

/** Checks every changed field with its own check. Fields without one are refused. */
export function checkFields(checks, changes) {
  const clean = {};
  for (const [name, value] of Object.entries(changes)) {
    if (!Object.hasOwn(checks, name)) throw new RuleError('That setting does not exist.');
    clean[name] = checks[name](value);
  }
  return clean;
}

export function text(value, max, message) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (clean.length === 0 || clean.length > max) throw new RuleError(message);
  return clean;
}
