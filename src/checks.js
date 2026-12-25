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

export function wholeNumber(value, min, max, message) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RuleError(message);
  return value;
}

export function yesNo(value) {
  if (typeof value !== 'boolean') throw new RuleError('Choose yes or no.');
  return value;
}

export function oneOf(value, options, message) {
  if (!options.includes(value)) throw new RuleError(message);
  return value;
}

/** Accepts a real calendar date as YYYY-MM-DD, or an empty string. */
export function optionalDate(value, message) {
  if (value === '') return value;
  const time = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time) || !new Date(time).toISOString().startsWith(value)) {
    throw new RuleError(message);
  }
  return value;
}
