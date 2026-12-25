// Mystery Packs: groups take turns opening a pack. After opening one, a group may keep its
// card or swap it with a group that opened earlier. Keeper cards can't be swapped.

import { KEEPER, RuleError, pick, playersOf, possibleDeals, shuffle } from '../rules.js';

export const packs = {
  name: 'Mystery Packs',

  start(match, random) {
    const order = shuffle(playersOf(match), random);
    return {
      order,
      turn: 0,
      step: 'open', // then 'decide', if there is a group to swap with
      packs: order.map(() => ({ card: null, holder: null })),
    };
  },

  active({ game }) {
    return game.order.slice(game.turn, game.turn + 1);
  },

  isDone({ game }) {
    return game.turn === game.order.length;
  },

  tickets({ game, given }) {
    const tickets = { ...given };
    for (const { card, holder } of game.packs) {
      if (holder) tickets[holder] = card;
    }
    return tickets;
  },

  act(match, groupId, action, random) {
    const { game } = match;
    if (!packs.active(match).includes(groupId)) throw new RuleError("It isn't your turn.");

    if (game.step === 'open') {
      openPack(match, groupId, action, random);
      if (swapTargets(match, groupId).length > 0) {
        game.step = 'decide';
        return;
      }
    } else if (action.type === 'swap') {
      swap(match, groupId, action.with);
    } else if (action.type === 'keep') {
      match.log.push({ type: 'keep', group: groupId });
    } else {
      throw new RuleError('Keep your card, or choose a group to swap with.');
    }

    game.turn += 1;
    game.step = 'open';
  },

  autoAct(match, random) {
    const [groupId] = packs.active(match);
    if (match.game.step === 'decide') {
      packs.act(match, groupId, { type: 'keep' }, random);
      return;
    }
    const closed = match.game.packs.flatMap((pack, index) => (pack.holder ? [] : [index]));
    packs.act(match, groupId, { type: 'open', pack: pick(closed, random) }, random);
  },

  // Closed packs hide nothing: a card is only drawn when its pack is opened.
  view(match) {
    const [groupId] = packs.active(match);
    const deciding = match.game.step === 'decide';
    return { ...match.game, swapTargets: deciding ? swapTargets(match, groupId) : [] };
  },
};

/** The groups this one may swap with: they hold another card, and no keeper card is involved. */
export function swapTargets(match, groupId) {
  const mine = packs.tickets(match)[groupId];
  if (!match.settings.allowSwaps || mine === KEEPER) return [];
  return match.game.packs
    .filter(({ card, holder }) => holder && card !== mine && card !== KEEPER)
    .map(({ holder }) => holder);
}

function openPack(match, groupId, action, random) {
  const chosen = action.type === 'open' && Number.isInteger(action.pack);
  const pack = chosen ? match.game.packs[action.pack] : null;
  if (!pack) throw new RuleError('Choose a pack to open.');
  if (pack.holder) throw new RuleError('That pack is already open.');

  const deal = pick(possibleDeals(match.groupIds, packs.tickets(match)), random);
  pack.card = deal[groupId];
  pack.holder = groupId;
  match.log.push({ type: 'open', group: groupId, pack: action.pack, card: pack.card });
}

function swap(match, groupId, other) {
  if (!swapTargets(match, groupId).includes(other)) {
    throw new RuleError("You can't swap with that group.");
  }
  const mine = match.game.packs.find((pack) => pack.holder === groupId);
  const theirs = match.game.packs.find((pack) => pack.holder === other);
  [mine.holder, theirs.holder] = [other, groupId];
  match.log.push({ type: 'swap', group: groupId, with: other });
}
