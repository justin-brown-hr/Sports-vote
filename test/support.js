import { firstSettings } from '../src/match.js';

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
    next: { settings: { ...firstSettings, game: 'packs', turnSeconds: 0, ...settings }, claims: {}, isCreated: true },
    match: null,
    history,
  };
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
