import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  catchUp,
  createGame,
  isOverdue,
  newDay,
  openSwitchCards,
  removeResult,
  startMatch,
  stopMatch,
  takeBackSwitchCard,
  timeOut,
  useSwitchCard,
  viewMatch,
} from '../src/match.js';
import { FOOTBALL, RuleError, VOLLEYBALL, sportOf } from '../src/rules.js';
import { makeDb, pastDay, seededRandom } from './support.js';

const random = seededRandom(11);

/** Plays the whole match day and returns its replay. */
function playToTheEnd(db, now) {
  let replay = startMatch(db, random, now);
  while (!replay) replay = timeOut(db, random, now);
  return replay;
}

// Group 1 has had football twice in a row, and group 6 volleyball twice.
const twoDays = () => [
  pastDay(['g1', 'g2', 'g3'], { id: 'first' }),
  pastDay(['g4', 'g1', 'g5'], { id: 'second' }),
];

test('a game needs a name before it can start', () => {
  const db = makeDb();
  db.next = newDay();
  assert.throws(() => startMatch(db, random), RuleError);
  createGame(db, 'Tuesday');
  createGame(db, '  Friday   game ');
  assert.deepEqual([viewMatch(db).title, viewMatch(db).isCreated], ['Friday game', true]);
  startMatch(db, random);
  assert.equal(viewMatch(db).title, 'Friday game');
  assert.equal(db.next.isCreated, false);
  assert.throws(() => createGame(db, 'Next'), RuleError);
});

test('every page can count down from five, and then the first group gets its full time', () => {
  const db = makeDb({ settings: { turnSeconds: 30 } });
  const now = Date.now();
  startMatch(db, random, now);
  const { startsAt, turnEndsAt } = viewMatch(db);
  assert.ok(startsAt - now > 5000);
  assert.ok(turnEndsAt - startsAt >= 30_000);
});

test('names that make no sense are refused', () => {
  const db = makeDb();
  const before = structuredClone(db.next);
  for (const title of ['   ', '', undefined, 7, 'x'.repeat(61)]) {
    assert.throws(() => createGame(db, title), RuleError);
  }
  assert.deepEqual(db.next, before);
});

test('only one game can run at a time', () => {
  const db = makeDb();
  startMatch(db, random);
  assert.throws(() => startMatch(db, random), /already running/);
});

test('the clock gives each move the time the admin chose, and the first one some more', () => {
  const db = makeDb({ settings: { turnSeconds: 30 } });
  startMatch(db, random, 1_000);
  assert.equal(db.match.turnEndsAt, 40_500);
  timeOut(db, random, 40_500);
  assert.equal(db.match.turnEndsAt, 70_500);
});

test('a move that arrives just after the clock reached zero still counts', () => {
  const db = makeDb({ settings: { turnSeconds: 30 } });
  startMatch(db, random, 1_000);
  assert.equal(isOverdue(db, 41_500), false);
  assert.equal(catchUp(db, random, 41_500), null);
  assert.equal(db.match.log.length, 0);
  assert.equal(isOverdue(db, 42_500), true);
  catchUp(db, random, 42_500);
  assert.equal(db.match.log.length, 1);
});

test('after a break without any open page, all late moves are made at once', () => {
  const db = makeDb({ settings: { turnSeconds: 30 } });
  startMatch(db, random, 1_000);
  const replay = catchUp(db, random, 24 * 60 * 60 * 1000);
  assert.equal(db.match.phase, 'finished');
  assert.ok(db.match.finishedAt < 10 * 60 * 1000, 'the game ended when its last move was due');
  assert.equal(replay.frames.length, db.match.log.length + 2);
  assert.equal(db.history.length, 1);
});

test('a finished game is stored as a history card', () => {
  const db = makeDb({ settings: { title: 'Tuesday', game: 'shootout' } });
  const { id } = playToTheEnd(db, new Date(2026, 11, 29, 18, 30).getTime());
  db.groups[0].name = 'New name';

  const [day] = db.history;
  assert.equal(day.replayId, id);
  assert.equal(day.date, '2026-12-29');
  assert.equal(day.title, 'Tuesday');
  assert.equal(day.game, 'shootout');
  assert.deepEqual(day.cards, viewMatch(db, null, db.match.finishedAt).tickets);
  assert.equal(day.groups[0].name, 'Group 1', 'the card keeps the names of that day');
});

test('the date of the next match day is used once', () => {
  const db = makeDb({ settings: { date: '2027-01-05' } });
  playToTheEnd(db);
  assert.equal(db.history[0].date, '2027-01-05');
  assert.equal(db.next.settings.date, '');
});

test('the replay shows the start, every move and the result', () => {
  const db = makeDb({ settings: { turnSeconds: 30 } });
  const { frames } = playToTheEnd(db);
  const last = frames.at(-1);
  assert.equal(frames[0].phase, 'lobby');
  assert.deepEqual(
    frames.slice(1).map(({ log }) => log.length),
    Array.from({ length: last.log.length + 1 }, (_, moves) => moves),
  );
  assert.equal(last.phase, 'finished');
  assert.ok(frames.every(({ turnEndsAt }) => turnEndsAt === null));
  assert.equal(db.match.frames.length, 0, 'the big replay is not kept twice');
});

test('the tickets stay on the screens for twelve hours', () => {
  const db = makeDb({ settings: { title: 'Tuesday' } });
  playToTheEnd(db);
  const hour = 60 * 60 * 1000;
  assert.equal(viewMatch(db, null, db.match.finishedAt + 11 * hour).phase, 'finished');
  const later = viewMatch(db, null, db.match.finishedAt + 13 * hour);
  assert.deepEqual([later.phase, later.title], ['lobby', 'Match day']);

  createGame(db, 'Friday');
  const next = viewMatch(db, null, db.match.finishedAt + hour);
  assert.deepEqual([next.phase, next.title], ['lobby', 'Friday'], 'or until the next game');
});

test('stopping a game stores nothing and gives the switch cards back', () => {
  const db = makeDb({ history: twoDays(), settings: { date: '2027-01-05' } });
  useSwitchCard(db, 'g1');
  startMatch(db, random);
  assert.deepEqual(db.next.claims, {});
  stopMatch(db);
  assert.equal(db.match, null);
  assert.equal(db.history.length, 2);
  assert.deepEqual(db.next.claims, { g1: VOLLEYBALL });
  assert.equal(db.next.settings.date, '2027-01-05');
  assert.equal(db.next.isCreated, true, 'it can start again');
  assert.throws(() => stopMatch(db), RuleError);
});

test('removing a match day also takes its tickets off the screens', () => {
  const db = makeDb({ history: twoDays() });
  const replay = playToTheEnd(db);
  const { id } = db.match;
  removeResult(db, 'first');
  assert.equal(viewMatch(db).phase, 'finished');
  assert.equal(removeResult(db, id).replayId, replay.id);
  assert.equal(viewMatch(db).phase, 'lobby');
  assert.deepEqual(
    db.history.map((day) => day.id),
    ['second'],
  );
  assert.throws(() => removeResult(db, id), RuleError);
});

test('the surprise wheel picks a game, but never the last one again', () => {
  const picked = new Set();
  for (let i = 0; i < 60; i++) {
    const db = makeDb({ history: [pastDay(['g1', 'g2', 'g3'])], settings: { game: 'surprise' } });
    playToTheEnd(db);
    assert.deepEqual(db.match.wheel, ['shootout', 'deadline']);
    assert.equal(db.next.settings.game, 'surprise');
    picked.add(db.match.gameId);
  }
  assert.deepEqual([...picked].sort(), ['deadline', 'shootout']);
});

test('when every group uses a switch card, the tickets are out at once', () => {
  const db = makeDb({ history: [pastDay(['g1', 'g2', 'g3']), pastDay(['g2', 'g1', 'g3'])] });
  for (const { id } of db.groups) useSwitchCard(db, id);
  assert.ok(startMatch(db, random), 'the game is over right away');
  const { cards } = db.history.at(-1);
  const football = Object.keys(cards).filter((id) => sportOf(cards[id]) === FOOTBALL);
  assert.deepEqual(football, ['g4', 'g5', 'g6']);
});

test('switch cards can be used and taken back between games', () => {
  const db = makeDb({ history: twoDays() });
  useSwitchCard(db, 'g1');
  assert.deepEqual(viewMatch(db).tickets, { g1: VOLLEYBALL });
  takeBackSwitchCard(db, 'g1');
  assert.deepEqual(db.next.claims, {});
  assert.throws(() => useSwitchCard(db, 'g2'), RuleError);

  startMatch(db, random);
  assert.deepEqual(openSwitchCards(db), {}, 'the running game can still change who gets one');
  assert.throws(() => useSwitchCard(db, 'g1'), RuleError);
});
