import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packs, swapTargets } from '../src/games/packs.js';
import { play, startMatch, timeOut, useSwitchCard } from '../src/match.js';
import { FOOTBALL, KEEPER, RuleError, VOLLEYBALL, sportOf } from '../src/rules.js';
import { makeDb, pastDay, seededRandom } from './support.js';

test('a swap exchanges two cards and ends the turn', () => {
  const random = seededRandom(3);
  const db = makeDb();
  startMatch(db, random);
  while (db.match.game.step === 'open') timeOut(db, random);

  const [group] = packs.active(db.match);
  const [other] = swapTargets(db.match, group);
  const { turn } = db.match.game;
  const before = packs.tickets(db.match);
  play(db, group, { type: 'swap', with: other }, random);
  const after = packs.tickets(db.match);

  assert.equal(after[group], before[other]);
  assert.equal(after[other], before[group]);
  assert.equal(db.match.game.turn, turn + 1);
});

test("keeper cards can't be swapped", () => {
  const db = makeDb();
  startMatch(db, seededRandom(1));
  db.match.game = {
    order: ['g1', 'g2', 'g3', 'g5', 'g4', 'g6'],
    turn: 3,
    step: 'decide',
    packs: [
      { card: KEEPER, holder: 'g1' },
      { card: FOOTBALL, holder: 'g2' },
      { card: VOLLEYBALL, holder: 'g3' },
      { card: VOLLEYBALL, holder: 'g5' },
      { card: null, holder: null },
      { card: null, holder: null },
    ],
  };
  assert.deepEqual(swapTargets(db.match, 'g1'), []);
  assert.deepEqual(swapTargets(db.match, 'g2'), ['g3', 'g5']);
  assert.deepEqual(swapTargets(db.match, 'g5'), ['g2']);
});

test('without swaps, every group just opens one pack', () => {
  const random = seededRandom(5);
  const db = makeDb({ settings: { allowSwaps: false } });
  startMatch(db, random);
  for (let opened = 0; opened < 6; opened++) timeOut(db, random);
  assert.equal(db.match.phase, 'finished');
  assert.ok(db.match.log.every(({ type }) => type === 'open'));
});

test('groups that use a switch card get their sport and sit out the game', () => {
  const history = [pastDay(['g1', 'g2', 'g3']), pastDay(['g4', 'g1', 'g5'])];
  const random = seededRandom(9);
  for (let i = 0; i < 200; i++) {
    const db = makeDb({ history: [...history] });
    useSwitchCard(db, 'g1');
    useSwitchCard(db, 'g6');
    startMatch(db, random);
    assert.deepEqual(db.match.game.order.toSorted(), ['g2', 'g3', 'g4', 'g5']);
    while (db.match.phase === 'playing') timeOut(db, random);
    const { cards } = db.history.at(-1);
    assert.equal(cards.g1, VOLLEYBALL);
    assert.equal(sportOf(cards.g6), FOOTBALL);
  }
});

test('moves that break the rules are refused', () => {
  const random = seededRandom(2);
  const db = makeDb();
  startMatch(db, random);
  const [first, second] = db.match.game.order;

  assert.throws(() => play(db, second, { type: 'open', pack: 0 }, random), RuleError);
  assert.throws(() => play(db, first, { type: 'open', pack: 6 }, random), RuleError);
  assert.throws(() => play(db, first, { type: 'open', pack: 'length' }, random), RuleError);
  assert.throws(() => play(db, first, { type: 'keep' }, random), RuleError);
  assert.throws(() => play(db, first, null, random), RuleError);

  play(db, first, { type: 'open', pack: 0 }, random);
  assert.throws(() => play(db, second, { type: 'open', pack: 0 }, random), RuleError);

  while (db.match.game.step === 'open') timeOut(db, random);
  const [active] = packs.active(db.match);
  for (const other of [active, 'nobody', undefined]) {
    assert.throws(() => play(db, active, { type: 'swap', with: other }, random), RuleError);
  }
});
