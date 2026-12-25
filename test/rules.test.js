import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FOOTBALL,
  KEEPER,
  VOLLEYBALL,
  choicesFor,
  freePicks,
  possibleDeals,
  sportOf,
  switchCards,
} from '../src/rules.js';
import { groupIds, pastDay, sixCards } from './support.js';

const deals = possibleDeals(groupIds);

test('every deal has three volleyball cards, one football card and two keeper cards', () => {
  assert.equal(deals.length, 40);
  for (const deal of deals) assert.deepEqual(Object.values(deal).sort(), sixCards);
});

test('group 4 never gets a keeper card, and the other groups share them equally', () => {
  const count = (id, card) => deals.filter((deal) => deal[id] === card).length;
  const cards = [VOLLEYBALL, FOOTBALL, KEEPER];
  for (const id of groupIds) {
    const expected = id === 'g4' ? [30, 10, 0] : [18, 6, 16];
    assert.deepEqual(
      cards.map((card) => count(id, card)),
      expected,
      id,
    );
  }
});

test('deals agree with the cards already given out', () => {
  const given = { g1: KEEPER, g2: FOOTBALL };
  const rest = possibleDeals(groupIds, given);
  assert.equal(rest.length, 3); // Group 3, 5 or 6 gets the other keeper card.
  for (const deal of rest) assert.deepEqual({ ...deal, ...given }, deal);
});

test('a group can only choose a card that is left', () => {
  assert.deepEqual(choicesFor('g1', {}), [VOLLEYBALL, FOOTBALL, KEEPER]);
  assert.deepEqual(choicesFor('g1', { g2: FOOTBALL }), [VOLLEYBALL, KEEPER]);
  assert.deepEqual(choicesFor('g4', { g2: FOOTBALL }), [VOLLEYBALL]);
});

test('three groups choose when all six play', () => {
  assert.equal(freePicks(groupIds, {}), 3);
});

test('whatever the best groups choose, the other cards can always be dealt', () => {
  const seen = new Set();
  const explore = (tickets, picks) => {
    const key = `${groupIds.map((id) => tickets[id] ?? '-')} ${picks}`;
    if (seen.has(key)) return;
    seen.add(key);
    assert.ok(possibleDeals(groupIds, tickets).length > 0, key);
    if (picks === 0) return;
    for (const id of groupIds.filter((one) => !tickets[one])) {
      const choices = choicesFor(id, tickets);
      assert.ok(choices.length > 0, key);
      for (const card of choices) explore({ ...tickets, [id]: card }, picks - 1);
    }
  };

  // Start from everything that switch cards can give out: any part of any deal.
  for (const deal of deals) {
    for (let part = 0; part < 64; part++) {
      const ids = groupIds.filter((id, index) => part & (1 << index));
      const given = Object.fromEntries(ids.map((id) => [id, deal[id]]));
      explore(given, freePicks(groupIds, given));
    }
  }
});

test('a switch card offers the sport a group has missed twice', () => {
  const history = [pastDay(['g1', 'g2', 'g3']), pastDay(['g4', 'g1', 'g5'])];
  assert.deepEqual(switchCards(groupIds, history), { g1: VOLLEYBALL, g6: FOOTBALL });
  assert.deepEqual(switchCards(groupIds, history.slice(1)), {});
});

test('all switch cards can be used at once, whatever the last two match days were', () => {
  for (const earlier of deals) {
    for (const latest of deals) {
      const claims = Object.entries(switchCards(groupIds, [{ cards: earlier }, { cards: latest }]));
      const fits = (deal) => claims.every(([id, sport]) => sportOf(deal[id]) === sport);
      assert.ok(deals.some(fits), JSON.stringify([earlier, latest]));
    }
  }
});
