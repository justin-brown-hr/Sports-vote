// The six cards of every match day, and which group can get which card.

import { randomInt } from 'node:crypto';

export const VOLLEYBALL = 'volleyball';
export const FOOTBALL = 'football';
export const KEEPER = 'keeper'; // football too, but the group has to bring a goalkeeper

const allCards = [VOLLEYBALL, VOLLEYBALL, VOLLEYBALL, FOOTBALL, KEEPER, KEEPER];

// These groups have nobody who can play in goal, so they never get a keeper card. This is a
// quiet rule: don't send it to a browser, and don't let a page hint at it.
const neverKeeper = ['g4'];

/** Something the rules do not allow. The message is shown to the person playing. */
export class RuleError extends Error {}

/** Returns a whole number from 0 to n - 1. Tests pass in a repeatable version. */
export const secureRandom = (n) => randomInt(n);

export const pick = (list, random) => list[random(list.length)];

export function shuffle(list, random) {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export const sportOf = (card) => (card === KEEPER ? FOOTBALL : card);

const mayHold = (groupId, card) => card !== KEEPER || !neverKeeper.includes(groupId);

/** The groups that play the game. A group that used its switch card already has its card. */
export const playersOf = ({ given, groupIds }) => groupIds.filter((id) => !given[id]);

/** The cards that nobody has yet. */
export function cardsLeft(tickets) {
  const left = [...allCards];
  for (const card of Object.values(tickets)) left.splice(left.indexOf(card), 1);
  return left;
}

/** The kinds of cards a group can take now. */
export const choicesFor = (groupId, tickets) =>
  [...new Set(cardsLeft(tickets))].filter((card) => mayHold(groupId, card));

/**
 * Lists every way to deal the six cards that agrees with the cards already given out. Picking
 * one of them at random is like shuffling the cards, and dealing again if a group gets a card
 * it can't use.
 *
 * @param {string[]} groupIds
 * @param {Record<string, string>} tickets group id -> card, for the cards given out so far
 * @returns {Record<string, string>[]}
 */
export function possibleDeals(groupIds, tickets = {}) {
  let deals = [{ deal: {}, left: allCards }];
  for (const id of groupIds) {
    const isPossible = (card) => (tickets[id] ? tickets[id] === card : mayHold(id, card));
    deals = deals.flatMap(({ deal, left }) =>
      [...new Set(left)].filter(isPossible).map((card) => ({
        deal: { ...deal, [id]: card },
        left: left.toSpliced(left.indexOf(card), 1),
      })),
    );
  }
  return deals.map(({ deal }) => deal);
}

/**
 * How many groups may choose their own card before the rest is dealt: up to half of the
 * players. Enough cards without keeper duty stay in the deal for the groups that need one.
 */
export function freePicks(groupIds, tickets) {
  const players = groupIds.filter((id) => !tickets[id]).length;
  const withoutDuty = cardsLeft(tickets).filter((card) => card !== KEEPER).length;
  return Math.max(0, Math.min(Math.floor(players / 2), withoutDuty - neverKeeper.length));
}

/**
 * A group that had the same sport on both of the last two match days may switch to the other
 * one. There is always room: with three groups on each side, as many groups are stuck on
 * football as on volleyball.
 *
 * @returns {Record<string, string>} group id -> sport it may switch to
 */
export function switchCards(groupIds, history) {
  if (history.length < 2) return {};
  const [earlier, latest] = history.slice(-2).map(({ cards }) => cards);
  const result = {};
  for (const id of groupIds) {
    const sport = sportOf(latest[id]);
    if (sportOf(earlier[id]) === sport) result[id] = sport === FOOTBALL ? VOLLEYBALL : FOOTBALL;
  }
  return result;
}
