import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play, startMatch, timeOut, viewMatch } from '../src/match.js';
import { FOOTBALL, KEEPER, VOLLEYBALL } from '../src/rules.js';
import { groupIds, makeDb, pastDay, seededRandom } from './support.js';

function start({ history, random = seededRandom(1), ...settings } = {}) {
  const db = makeDb({ history, settings: { game: 'deadline', date: '2026-12-29', ...settings } });
  startMatch(db, random, 1_000);
  return db;
}

/** Places bids written as ['football', 50], for groups 1 to 6 in this order. */
function bidAll(db, bids, random = seededRandom(1)) {
  bids.forEach(([card, coins], index) => {
    play(db, groupIds[index], { type: 'bid', card, coins }, random);
  });
  return db.history.at(-1);
}

test('the three highest bids get their card and pay, and the rest is dealt', () => {
  const { cards, paid } = bidAll(start(), [
    [FOOTBALL, 20],
    [FOOTBALL, 50],
    [VOLLEYBALL, 40],
    [VOLLEYBALL, 30],
    [KEEPER, 10],
    [VOLLEYBALL, 0],
  ]);
  assert.deepEqual([cards.g2, cards.g3, cards.g4], [FOOTBALL, VOLLEYBALL, VOLLEYBALL]);
  assert.deepEqual([cards.g1, cards.g5, cards.g6].sort(), [KEEPER, KEEPER, VOLLEYBALL]);
  assert.deepEqual(paid, { g2: 50, g3: 40, g4: 30 });
});

test('a bid on a card that is gone costs nothing, and the next bid gets its turn', () => {
  const db = start();
  const { paid } = bidAll(db, [
    [FOOTBALL, 50],
    [FOOTBALL, 40],
    [VOLLEYBALL, 30],
    [VOLLEYBALL, 20],
    [VOLLEYBALL, 10],
    [KEEPER, 5],
  ]);
  assert.deepEqual(db.match.game.won, ['g1', 'g3', 'g4']);
  assert.deepEqual(paid, { g1: 50, g3: 30, g4: 20 });
});

test('equal bids are decided by lot', () => {
  const random = seededRandom(8);
  const winners = new Set();
  for (let i = 0; i < 80; i++) {
    const { cards, paid } = bidAll(
      start({ random }),
      groupIds.map(() => [FOOTBALL, 10]),
      random,
    );
    const [winner] = Object.keys(paid);
    assert.equal(cards[winner], FOOTBALL);
    winners.add(winner);
  }
  assert.deepEqual([...winners].sort(), groupIds);
});

test('coins spent this month are gone until the next month', () => {
  const history = [
    pastDay(['g1', 'g2', 'g3'], { date: '2026-11-28', paid: { g1: 90 } }),
    pastDay(['g1', 'g2', 'g3'], { date: '2026-12-22', paid: { g1: 30, g2: 100 } }),
  ];
  const { purses } = start({ history }).match.game;
  assert.deepEqual(purses, { g1: 70, g2: 0, g3: 100, g4: 100, g5: 100, g6: 100 });
});

test('bids and choices stay secret until the last bid is in', () => {
  const db = start();
  play(db, 'g1', { type: 'bid', card: FOOTBALL, coins: 77 }, seededRandom(1));
  for (const account of [null, 'admin', 'g2']) {
    const { game, log } = viewMatch(db, account);
    assert.deepEqual(game.bids, { g1: {} });
    assert.equal(game.choices.length > 0, account === 'g2');
    assert.doesNotMatch(JSON.stringify(log), /77|football/);
  }
  assert.deepEqual(viewMatch(db, 'g1').game.bids, { g1: { card: FOOTBALL, coins: 77 } });
});

test('one clock runs for all bids, and late groups get a card that is left', () => {
  const db = start({ turnSeconds: 60 });
  const random = seededRandom(1);
  play(db, 'g1', { type: 'bid', card: VOLLEYBALL, coins: 1 }, random, 30_000);
  assert.equal(db.match.turnEndsAt, 66_000);
  timeOut(db, random, 66_000);
  assert.equal(db.match.phase, 'finished');
  assert.equal(db.history[0].cards.g1, VOLLEYBALL);
  assert.deepEqual(db.history[0].paid, { g1: 1 });
});

test('bids that break the rules are refused', () => {
  const db = start();
  const bid = (group, card, coins) => () =>
    play(db, group, { type: 'bid', card, coins }, seededRandom(1));
  for (const coins of [101, -1, 1.5, '5', undefined]) {
    assert.throws(bid('g1', FOOTBALL, coins), /whole number of coins, from 0 to 100/);
  }
  assert.throws(bid('g1', 'tennis', 5), /cards on offer/);
  assert.throws(bid('g4', KEEPER, 5), /cards on offer/);
  assert.throws(bid('g7', FOOTBALL, 5), /already has its card/);
  bid('g1', FOOTBALL, 5)();
  assert.throws(bid('g1', FOOTBALL, 6), /already sealed/);
});
