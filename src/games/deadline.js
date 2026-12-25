// Transfer Deadline Day: every group secretly bids coins on the card it wants. All bids are
// opened together. The highest ones get their card and pay, and the other cards are dealt.

import {
  RuleError,
  cardsLeft,
  choicesFor,
  freePicks,
  pick,
  playersOf,
  possibleDeals,
  shuffle,
} from '../rules.js';

export const deadline = {
  name: 'Transfer Deadline Day',
  together: true,

  start(match, random, history) {
    const month = match.date.slice(0, 7);
    const thisMonth = history.filter((day) => day.date.startsWith(month));
    const purses = playersOf(match).map((id) => {
      const spent = thisMonth.reduce((sum, { paid }) => sum + (paid[id] ?? 0), 0);
      return [id, Math.max(0, match.settings.coinsPerMonth - spent)];
    });
    return {
      purses: Object.fromEntries(purses), // coins each group has left this month
      bids: {}, // group id -> { card, coins }
      won: [], // groups that got the card they bid on, highest bid first
      paid: {}, // group id -> coins
      picks: {}, // group id -> card, once the bids are open
    };
  },

  active({ game }) {
    return Object.keys(game.purses).filter((id) => !game.bids[id]);
  },

  isDone: ({ game }) => isOpen(game),

  tickets({ game, given }) {
    return { ...given, ...game.picks };
  },

  act(match, groupId, action, random) {
    const { bids, purses } = match.game;
    if (!Object.hasOwn(purses, groupId)) throw new RuleError('Your group already has its card.');
    if (bids[groupId]) throw new RuleError('Your bid is already sealed.');
    const { card, coins, type } = action;
    if (type !== 'bid' || !choicesFor(groupId, match.given).includes(card)) {
      throw new RuleError('Choose one of the cards on offer.');
    }
    if (!Number.isInteger(coins) || coins < 0 || coins > purses[groupId]) {
      throw new RuleError(`Bid a whole number of coins, from 0 to ${purses[groupId]}.`);
    }
    bids[groupId] = { card, coins };
    match.log.push({ type: 'bid', group: groupId }); // Everyone sees the log, so no details.
    if (deadline.active(match).length === 0) openBids(match, random);
  },

  /** Groups that miss the deadline have no wish. They get one of the cards that are left. */
  autoAct(match, random) {
    for (const id of deadline.active(match)) match.game.bids[id] = { card: null, coins: 0 };
    match.log.push({ type: 'timeUp' });
    openBids(match, random);
  },

  /** Until the bids are opened, a group only sees its own bid and its own choices. */
  view({ game, given }, account) {
    if (isOpen(game)) return { ...game, choices: [] };
    const bids = Object.entries(game.bids).map(([id, bid]) => [id, id === account ? bid : {}]);
    const isPlayer = Object.hasOwn(game.purses, account);
    return {
      ...game,
      bids: Object.fromEntries(bids),
      choices: isPlayer ? choicesFor(account, given) : [],
    };
  },
};

const isOpen = ({ picks }) => Object.keys(picks).length > 0;

function openBids(match, random) {
  const { game, given, groupIds } = match;
  const tickets = { ...given };
  // Shuffling first means that equal bids are ordered by lot.
  const bidders = shuffle(Object.keys(game.bids), random).sort(
    (a, b) => game.bids[b].coins - game.bids[a].coins,
  );

  for (const id of bidders) {
    const { card, coins } = game.bids[id];
    if (game.won.length === freePicks(groupIds, given)) break;
    if (!cardsLeft(tickets).includes(card)) continue; // A higher bid took the last one.
    tickets[id] = card;
    game.won.push(id);
    if (coins > 0) game.paid[id] = coins;
  }

  const deal = pick(possibleDeals(groupIds, tickets), random);
  for (const id of bidders) game.picks[id] = deal[id];
}
