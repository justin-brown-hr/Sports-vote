// Logins: one for the admin (the team lead) and one for each group lead.

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { checkFields, text } from './checks.js';
import { RuleError } from './rules.js';

export const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MAX_TRIES = 5; // wrong logins from one address, before it has to wait
const TRY_TIME = 30_000;

const scryptKey = promisify(scrypt);
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 100) {
    throw new RuleError('Use a password of 8 to 100 characters.');
  }
  const salt = randomBytes(16);
  const key = await scryptKey(password, salt, 32);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function passwordMatches(password, hash) {
  if (typeof password !== 'string' || password.length > 100 || !hash) return false;
  const [salt, key] = hash.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await scryptKey(password, salt, 32), key);
}

/** Returns the group with this login ID, or null. Group leads need no password. */
export function checkGroupLogin(db, loginId) {
  const login = findLogin(db, String(loginId).trim());
  return login && login.id !== 'admin' ? login.id : null;
}

export async function checkAdminLogin({ admin }, loginId, password) {
  const isAdmin = String(loginId).trim().toLowerCase() === admin.loginId.toLowerCase();
  return isAdmin && (await passwordMatches(password, admin.passwordHash));
}

/** Returns the token for the browser's cookie. Only its hash is stored. */
export function openSession(db, account, now = Date.now()) {
  for (const [key, session] of Object.entries(db.sessions)) {
    if (session.expiresAt <= now) delete db.sessions[key];
  }
  const token = randomBytes(32).toString('hex');
  db.sessions[hashToken(token)] = { account, expiresAt: now + SESSION_SECONDS * 1000 };
  return token;
}

/** Returns 'admin', a group id, or null if this browser isn't logged in. */
export function sessionAccount(db, token, now = Date.now()) {
  const session = token && db.sessions[hashToken(token)];
  return session && session.expiresAt > now ? session.account : null;
}

export function closeSession(db, token) {
  if (token) delete db.sessions[hashToken(token)];
}

/** Slows down password guessing. Every server counts on its own. */
export function createTryLimit() {
  const tries = new Map(); // address -> { count, until }
  /** Throws an error if this address has to wait. */
  function check(address, now = Date.now()) {
    for (const [old, { until }] of tries) if (until <= now) tries.delete(old);
    if (tries.get(address)?.count >= MAX_TRIES) {
      throw new RuleError('Too many tries. Wait 30 seconds, then try again.');
    }
  }
  return {
    check,
    count(address, now = Date.now()) {
      check(address, now);
      const { count, until } = tries.get(address) ?? { count: 0, until: now + TRY_TIME };
      tries.set(address, { count: count + 1, until });
    },
    clear: (address) => tries.delete(address),
  };
}

/** Logs the admin out everywhere, except in the browser that changed the password. */
export function setAdminPassword(db, passwordHash, token) {
  db.admin.passwordHash = passwordHash;
  closeSessionsOf(db, 'admin', hashToken(token));
}

export function changeGroup(db, groupId, changes) {
  const checks = {
    name: (value) => text(value, 24, 'Give the group a name of up to 24 characters.'),
    color: checkColor,
    loginId: (value) => checkLoginId(db, groupId, value),
  };
  const group = findGroup(db, groupId);
  const oldLoginId = group.loginId;
  Object.assign(group, checkFields(checks, changes));
  // The lead has to choose the new one.
  if (group.loginId !== oldLoginId) closeSessionsOf(db, groupId);
}

function findGroup(db, groupId) {
  const group = db.groups.find(({ id }) => id === groupId);
  if (!group) throw new RuleError('Choose a group.');
  return group;
}

function findLogin(db, loginId) {
  const logins = [{ id: 'admin', ...db.admin }, ...db.groups];
  return logins.find((login) => login.loginId.toLowerCase() === loginId.toLowerCase());
}

function checkLoginId(db, account, value) {
  const loginId = typeof value === 'string' ? value.trim() : '';
  if (!/^[\w.-]{3,30}$/.test(loginId)) {
    throw new RuleError('A login ID has 3 to 30 letters, numbers, dots, dashes or underscores.');
  }
  const owner = findLogin(db, loginId);
  if (owner && owner.id !== account) throw new RuleError('That login ID is already in use.');
  return loginId;
}

function checkColor(value) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new RuleError('Choose a bib color.');
  }
  return value.toLowerCase();
}

function closeSessionsOf(db, account, keptSession = null) {
  for (const [key, session] of Object.entries(db.sessions)) {
    if (session.account === account && key !== keptSession) delete db.sessions[key];
  }
}
