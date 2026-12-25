import { setTimeout as wait } from 'node:timers/promises';
import { firstSettings } from '../src/match.js';
import { scripts } from '../src/redis-store.js';

export const groupIds = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'];

/** The cards of every finished match day, in alphabetical order. */
export const sixCards = [
  'football',
  'keeper',
  'keeper',
  'volleyball',
  'volleyball',
  'volleyball',
];

/** A repeatable stand-in for secureRandom, so a failing test fails every time. */
export function seededRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
}

/** Six groups, and no game running. */
export function makeDb({ settings = {}, history = [] } = {}) {
  return {
    groups: groupIds.map((id) => ({ id, name: `Group ${id.slice(1)}`, color: '#123456' })),
    next: { settings: { ...firstSettings, turnSeconds: 0, ...settings }, claims: {} },
    match: null,
    history,
  };
}

/**
 * Acts like an Upstash database, as far as src/redis-store.js needs one. Answers take a random
 * moment, so that requests overtake each other like on a real network.
 */
export function fakeRedis() {
  const strings = new Map();
  const hashes = new Map();
  const hash = (key) => hashes.get(key) ?? hashes.set(key, new Map()).get(key);
  const requests = [];

  const commands = {
    DEL: (key) => Number(strings.delete(key)),
    GET: (key) => strings.get(key) ?? null,
    HSET(key, field, value) {
      hash(key).set(field, String(value));
      return 1;
    },
    INCR(key) {
      strings.set(key, String(Number(strings.get(key) ?? 0) + 1));
      return Number(strings.get(key));
    },
    SET(key, value, ...options) {
      if (options.includes('NX') && strings.has(key)) return null;
      strings.set(key, String(value));
      return 'OK';
    },
    EVAL(script, keyCount, ...rest) {
      const [dataKey, otherKey] = rest.slice(0, keyCount);
      const values = rest.slice(keyCount).map(String);
      const stored = hash(dataKey);
      const version = stored.get('version') ?? '0';
      if (script === scripts.load) {
        const data = version === values[0] ? null : (stored.get('data') ?? null);
        return [version, data, [...hash(otherKey)].flat()];
      }
      if (script !== scripts.save) throw new Error('This script is not known.');
      if (version !== values[0]) return 0;
      stored.set('version', values[1]).set('data', values[2]);
      if (otherKey) strings.set(otherKey, values[3]);
      return 1;
    },
  };

  async function fetch(url, { body, headers }) {
    requests.push(JSON.parse(body));
    await wait(Math.random() * 4);
    if (headers.Authorization !== 'Bearer token') {
      return Response.json({ error: 'WRONGPASS invalid or missing auth token' }, { status: 401 });
    }
    const run = ([name, ...args]) => ({ result: commands[name](...args) });
    const message = JSON.parse(body);
    const answer = url.endsWith('/pipeline') ? message.map(run) : run(message);
    await wait(Math.random() * 4);
    return Response.json(answer);
  }

  return { fetch, requests, token: 'token', url: 'https://example.upstash.io' };
}

/** A stored match day with these cards. */
export const dayWithCards = (cards, more) => ({
  id: 'earlier',
  date: '2026-12-22',
  title: 'Earlier',
  game: 'packs',
  paid: {},
  groups: [],
  ...more,
  cards,
});

/** A stored match day. The first football group has no keeper duty, the other two do. */
export function pastDay([free, ...keepers], more) {
  const cardOf = (id) => {
    if (id === free) return 'football';
    return keepers.includes(id) ? 'keeper' : 'volleyball';
  };
  return dayWithCards(Object.fromEntries(groupIds.map((id) => [id, cardOf(id)])), more);
}
