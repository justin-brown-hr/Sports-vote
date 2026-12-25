// Match days: preparing the next one, playing it, and storing the result.

import { randomBytes } from 'node:crypto';
import { checkFields, oneOf, optionalDate, text, wholeNumber, yesNo } from './checks.js';
import { gameList, games } from './games/index.js';
import { RuleError, freePicks, pick, possibleDeals, sportOf, switchCards } from './rules.js';

const RESULT_TIME = 12 * 60 * 60 * 1000; // how long the tickets stay on every screen
const START_TIME = 5000; // extra time for the first move, until every page has seen the start
const WHEEL_TIME = 5000; // and some more while the wheel spins
const GRACE_TIME = 1500; // for moves that are on their way when the clock reaches zero

export const firstSettings = {
  title: 'Match day',
  date: '', // YYYY-MM-DD. Empty means the day the game starts.
  game: 'packs', // or 'surprise', to let the wheel pick one
  turnSeconds: 60, // 0 means no time limit
  switchCards: true,
  allowSwaps: true, // Mystery Packs
  shots: 3, // Penalty Shootout, for each group
  coinsPerMonth: 100, // Transfer Deadline Day, for each group
};

const settingChecks = {
  title: (value) => text(value, 60, 'Give the match day a name of up to 60 characters.'),
  date: (value) => optionalDate(value, 'Choose a real date, or leave it empty.'),
  game: (value) =>
    oneOf(value, [...Object.keys(games), 'surprise'], 'Choose one of the games in the list.'),
  turnSeconds: (value) =>
    value === 0
      ? value
      : wholeNumber(value, 10, 600, 'A move can take 10 to 600 seconds, or 0 for no limit.'),
  switchCards: yesNo,
  allowSwaps: yesNo,
  shots: (value) => wholeNumber(value, 1, 5, 'A group can take 1 to 5 shots.'),
  coinsPerMonth: (value) => wholeNumber(value, 10, 1000, 'Give each group 10 to 1000 coins.'),
};

/** The next match day. The admin can prepare it at any time, even during a game. */
export const newDay = (settings = firstSettings) => ({
  settings: { ...settings, date: '' },
  claims: {}, // switch cards in use, as group id -> sport
});

const isPlaying = ({ match }) => match?.phase === 'playing';

export function changeSettings(db, changes) {
  Object.assign(db.next.settings, checkFields(settingChecks, changes));
  if (!db.next.settings.switchCards) db.next.claims = {};
}

/** The switch cards that groups can use for the next match day, as group id -> sport. */
export function openSwitchCards(db) {
  // The result of a running game can still change who gets one.
  if (isPlaying(db) || !db.next.settings.switchCards) return {};
  const groupIds = db.groups.map(({ id }) => id);
  return switchCards(groupIds, db.history);
}

export function useSwitchCard(db, groupId) {
  const sport = openSwitchCards(db)[groupId];
  if (!sport) throw new RuleError('Your group has no switch card right now.');
  db.next.claims[groupId] = sport;
}

export function takeBackSwitchCard(db, groupId) {
  delete db.next.claims[groupId];
}

/**
 * Starts the next match day. Like every function that can end a game, it returns the replay
 * if the game is over, and null if it goes on.
 */
export function startMatch(db, random, now = Date.now()) {
  if (isPlaying(db)) throw new RuleError('A game is already running.');
  const { claims, settings } = db.next;
  const groupIds = db.groups.map(({ id }) => id);
  const date = settings.date || localDate(now);
  // The surprise wheel never picks the game that was played last.
  const lastGame = db.history.at(-1)?.game;
  const wheel =
    settings.game === 'surprise' ? Object.keys(games).filter((id) => id !== lastGame) : null;

  const match = {
    id: `${date}-${now.toString(36)}`,
    phase: 'playing', // then 'finished'
    settings,
    date,
    groupIds,
    claims,
    given: cardsForClaims(groupIds, claims, random), // group id -> card
    wheel,
    gameId: wheel ? pick(wheel, random) : settings.game,
    game: null, // the state of the game itself
    log: [],
    turnEndsAt: null,
    finishedAt: null,
    frames: [showNextDay(db)], // what spectators saw after every move, for the replay
  };
  db.match = match;
  db.next = newDay(settings);

  // If many groups used a switch card, there may be nothing left to play for.
  const deals = possibleDeals(groupIds, match.given);
  if (deals.length === 1 || freePicks(groupIds, match.given) === 0) {
    match.given = pick(deals, random);
    return finish(db, now);
  }

  match.game = games[match.gameId].start(match, random, db.history);
  startClock(match, now + START_TIME + (wheel ? WHEEL_TIME : 0));
  match.frames.push(frameOf(match));
  return null;
}

export function play(db, groupId, action, random, now = Date.now()) {
  requirePlaying(db);
  if (!action || typeof action !== 'object') throw new RuleError('Choose a move.');
  games[db.match.gameId].act(db.match, groupId, action, random);
  return afterMove(db, now);
}

/** Moves for the groups that ran out of time. */
export function timeOut(db, random, now = Date.now()) {
  requirePlaying(db);
  games[db.match.gameId].autoAct(db.match, random);
  return afterMove(db, now);
}

export const isOverdue = ({ match }, now = Date.now()) =>
  Boolean(match?.turnEndsAt) && now > match.turnEndsAt + GRACE_TIME;

/**
 * Makes all moves that are overdue. If nobody had a page open for a while, that can be several
 * moves or the rest of the game, each at the time it was due.
 */
export function catchUp(db, random, now = Date.now()) {
  let replay = null;
  while (isOverdue(db, now)) replay = timeOut(db, random, db.match.turnEndsAt + GRACE_TIME);
  return replay;
}

/** Ends a running game without a result. Switch cards can be used again. */
export function stopMatch(db) {
  requirePlaying(db);
  const { claims, settings } = db.match;
  if (db.next.settings.switchCards) db.next.claims = claims;
  db.next.settings.date ||= settings.date;
  db.match = null;
}

/** Returns the removed match day, whose replay is still stored. */
export function removeResult(db, id) {
  const index = db.history.findIndex((day) => day.id === id);
  if (index === -1) throw new RuleError('This match day is already gone.');
  const [day] = db.history.splice(index, 1);
  if (db.match?.id === id) db.match = null;
  db.next.claims = {}; // Switch cards depend on the last two results.
  return day;
}

/** What an account may see. Spectators have no account. */
export function viewMatch(db, account = null, now = Date.now()) {
  const { match } = db;
  const isOver = match?.phase === 'finished' && now > match.finishedAt + RESULT_TIME;
  return !match || isOver ? showNextDay(db) : showMatch(match, account);
}

/** Before a game, the fields already show the groups that used a switch card. */
function showNextDay({ next: { claims, settings } }) {
  return {
    id: null,
    phase: 'lobby',
    title: settings.title,
    date: settings.date || null,
    gameId: settings.game,
    wheel: null,
    shots: settings.shots,
    given: claims,
    tickets: claims,
    active: [],
    game: null,
    log: [],
    turnEndsAt: null,
  };
}

function showMatch(match, account = null) {
  const { date, gameId, given, id, log, phase, settings, turnEndsAt, wheel } = match;
  return {
    id,
    phase,
    title: settings.title,
    date,
    gameId,
    wheel,
    shots: settings.shots,
    given,
    tickets: ticketsOf(match),
    active: phase === 'playing' ? games[gameId].active(match) : [],
    game: match.game && games[gameId].view(match, account),
    log,
    turnEndsAt,
  };
}

/**
 * What spectators see now, for the replay. It has to be a copy, because the match itself keeps
 * changing. An old clock would only be confusing in a replay.
 */
const frameOf = (match) => structuredClone({ ...showMatch(match), turnEndsAt: null });

const ticketsOf = (match) => (match.game ? games[match.gameId].tickets(match) : match.given);

/** Groups with a switch card get a card of their sport before the game starts. */
function cardsForClaims(groupIds, claims, random) {
  const ids = Object.keys(claims);
  const deals = possibleDeals(groupIds).filter((deal) =>
    ids.every((id) => sportOf(deal[id]) === claims[id]),
  );
  const deal = pick(deals, random);
  return Object.fromEntries(ids.map((id) => [id, deal[id]]));
}

function afterMove(db, now) {
  const { match } = db;
  const game = games[match.gameId];
  if (game.isDone(match)) return finish(db, now);
  if (!game.together) startClock(match, now);
  match.frames.push(frameOf(match));
  return null;
}

function startClock(match, now) {
  const { turnSeconds } = match.settings;
  match.turnEndsAt = turnSeconds ? now + turnSeconds * 1000 : null;
}

/** Stores the match day in the history and returns its replay. */
function finish(db, now) {
  const { match } = db;
  match.phase = 'finished';
  match.turnEndsAt = null;
  match.finishedAt = now;

  const { date, frames, game, gameId, id, settings } = match;
  // Names and colors can change later. The history keeps the ones from this day.
  const groups = db.groups.map((group) => ({ id: group.id, name: group.name, color: group.color }));
  // If two servers end the game at the same time, only one result counts. With different names,
  // the replay of the other one can't replace the right one.
  const replayId = `${id}-${randomBytes(4).toString('hex')}`;
  db.history.push({
    id,
    replayId,
    date,
    title: settings.title,
    game: gameId,
    cards: ticketsOf(match),
    paid: game?.paid ?? {},
    groups,
  });

  match.frames = [];
  return { id: replayId, games: gameList, groups, frames: [...frames, frameOf(match)] };
}

function requirePlaying(db) {
  if (!isPlaying(db)) throw new RuleError('No game is running.');
}

function localDate(time) {
  const day = new Date(time);
  const twoDigits = (n) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${twoDigits(day.getMonth() + 1)}-${twoDigits(day.getDate())}`;
}
