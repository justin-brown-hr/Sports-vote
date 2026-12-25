import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BAR, POST, score } from '../src/games/shootout.js';
import { play, startMatch, timeOut, viewMatch } from '../src/match.js';
import { FOOTBALL, KEEPER, RuleError, VOLLEYBALL } from '../src/rules.js';
import { groupIds, makeDb, seededRandom } from './support.js';

function start(settings, random = seededRandom(1)) {
  const db = makeDb({ settings: { game: 'shootout', ...settings } });
  startMatch(db, random);
  return db;
}

/** Jumps to the moment when the shooting is over, with this ranking. */
function startChoosing(ranking) {
  const db = start();
  const choosers = ranking.slice(0, 3);
  Object.assign(db.match.game, { step: 'choose', queue: [], ranking, choosers });
  return db;
}

const choose = (db, group, card) =>
  play(db, group, { type: 'choose', card }, seededRandom(1));

test('every group shoots once per round', () => {
  const random = seededRandom(3);
  const db = start({ shots: 2 }, random);
  const { order } = db.match.game;
  for (let i = 0; i < 12; i++) timeOut(db, random);
  assert.deepEqual(
    db.match.game.shots.map((shot) => shot.group),
    [...order, ...order],
  );
});

test('more points means a better place, and only tied groups shoot again', () => {
  const random = seededRandom(5);
  let extraRounds = 0;
  for (let i = 0; i < 300; i++) {
    const db = start({}, random);
    while (db.match.game.step === 'shoot') timeOut(db, random);
    const { game } = db.match;

    const totals = game.order.map((id) => score(game, id));
    const tied = game.order.filter((id, index) =>
      totals.some((total, other) => other !== index && total === totals[index]),
    );
    const extra = game.shots.filter((shot) => shot.extra).map((shot) => shot.group);
    assert.deepEqual(extra, tied);
    if (extra.length > 0) extraRounds += 1;

    for (let place = 1; place < game.ranking.length; place++) {
      const [better, worse] = [game.ranking[place - 1], game.ranking[place]];
      const difference = score(game, better) - score(game, worse);
      const extraDifference = score(game, better, true) - score(game, worse, true);
      assert.ok(difference > 0 || (difference === 0 && extraDifference >= 0));
    }
    assert.deepEqual(game.choosers, game.ranking.slice(0, 3));
  }
  assert.ok(extraRounds > 0);
});

test('points match where the ball lands', () => {
  const random = seededRandom(6);
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const db = start({}, random);
    while (db.match.game.step === 'shoot') timeOut(db, random);
    for (const { outcome, points, x, y } of db.match.game.shots) {
      const onTarget = Math.abs(x) <= POST && y <= BAR;
      const zonePoints = Math.abs(x) < 2.44 ? 1 : y > 1.3 ? 5 : 3;
      assert.equal(outcome === 'missed', !onTarget);
      assert.equal(points, outcome === 'goal' ? zonePoints : 0);
      seen.add(`${outcome} ${points}`);
    }
  }
  assert.deepEqual([...seen].sort(), ['goal 1', 'goal 3', 'goal 5', 'missed 0', 'saved 0']);
});

test('the three best groups choose, and the others get the cards that are left', () => {
  const db = startChoosing(['g6', 'g4', 'g1', 'g2', 'g3', 'g5']);
  choose(db, 'g6', FOOTBALL);
  choose(db, 'g4', VOLLEYBALL);
  assert.equal(db.match.phase, 'playing');
  choose(db, 'g1', KEEPER);
  assert.equal(db.match.phase, 'finished');

  const { g1, g2, g3, g4, g5, g6 } = db.history[0].cards;
  assert.deepEqual([g6, g4, g1], [FOOTBALL, VOLLEYBALL, KEEPER]);
  assert.deepEqual([g2, g3, g5].sort(), [KEEPER, VOLLEYBALL, VOLLEYBALL]);
});

test('only cards that are left can be chosen', () => {
  const db = startChoosing(['g1', 'g4', 'g2', 'g3', 'g5', 'g6']);
  assert.throws(() => choose(db, 'g4', VOLLEYBALL), /isn't your turn/);
  choose(db, 'g1', FOOTBALL);
  for (const card of [FOOTBALL, KEEPER, 'tennis', undefined]) {
    assert.throws(() => choose(db, 'g4', card), /cards that are left/);
  }
  choose(db, 'g4', VOLLEYBALL);
});

test('a group is the only one that sees its choices', () => {
  const db = startChoosing(['g1', 'g2', 'g3', 'g4', 'g5', 'g6']);
  assert.deepEqual(viewMatch(db, 'g1').game.choices, [VOLLEYBALL, FOOTBALL, KEEPER]);
  for (const account of [null, 'admin', ...groupIds.slice(1)]) {
    assert.deepEqual(viewMatch(db, account).game.choices, []);
  }
});

test('shots that break the rules are refused', () => {
  const db = start();
  const random = seededRandom(1);
  const [group, other] = db.match.game.order;
  const shot = { type: 'shoot', x: 1, y: 1, power: 'firm' };
  const wrong = [
    { x: 4 },
    { y: -0.1 },
    { y: 2.5 },
    { x: NaN },
    { x: undefined },
    { y: 'high' },
    { power: 'laser' },
    { type: 'choose', card: FOOTBALL },
  ];
  for (const change of wrong) {
    assert.throws(() => play(db, group, { ...shot, ...change }, random), RuleError);
  }
  assert.throws(() => play(db, other, shot, random), RuleError);
  play(db, group, shot, random);
  assert.equal(db.match.game.shots.length, 1);
});
