// Mystery Packs on the page. The rules themselves are checked on the server.

import {
  bib,
  cardNames,
  gloves,
  h,
  holdersOf,
  player,
  sportNames,
  sportOf,
  wait,
} from './base.js';

const allCards = { volleyball: 3, football: 1, keeper: 2 };

export const packs = {
  summary: 'Open a pack, then keep your card or swap it with another group.',
  rules: () => [
    'The packs hide six cards: 3 volleyball, 1 football and 2 football (keeper).',
    'Open one when it is your turn. Then keep your card, or swap it with a group that opened before you.',
    "Keeper cards can't be swapped. Those two groups each bring a goalkeeper.",
  ],

  /** The groups on one field. A place belongs to a card, so swapped groups trade places. */
  slots({ game, given, log }, sport) {
    const opened = log
      .filter(({ card, type }) => type === 'open' && sportOf(card) === sport)
      .map(({ pack }) => game.packs[pack].holder);
    return [...holdersOf(given, sport), ...opened];
  },

  message({ active, match, mine }) {
    if (match.game.step === 'open') {
      return mine ? `${active.name}, choose a pack` : `${active.name} is choosing a pack`;
    }
    const card = match.tickets[active.id];
    return mine
      ? `${active.name}, you got ${card}. Keep it or swap?`
      : `${active.name} got ${card}. Will they swap?`;
  },

  actions({ active, group, match, mine, move }) {
    if (!mine || match.game.step !== 'decide') return [];
    return [
      h(
        'button',
        { class: 'button main', 'data-key': 'keep', onclick: () => move({ type: 'keep' }) },
        `Keep ${match.tickets[active.id]}`,
      ),
      ...match.game.swapTargets.map((id) =>
        h(
          'button',
          {
            class: 'button',
            'data-key': `swap-${id}`,
            onclick: () => move({ type: 'swap', with: id }),
          },
          bib(group(id)),
          `Swap with ${group(id).name}`,
        ),
      ),
    ];
  },

  bench({ active, group, match, mine, move }) {
    const { order, packs, step } = match.game;
    const waiting = order.filter((id) => !match.tickets[id]);
    const out = Object.values(match.tickets);
    const hidden = Object.entries(allCards).map(([card, count]) => ({
      card,
      count: count - out.filter((one) => one === card).length,
    }));
    return [
      h(
        'div',
        {},
        waiting.length > 0 && h('h3', {}, 'Next up'),
        h(
          'ol',
          { class: 'queue' },
          waiting.map((id) =>
            h('li', { class: id === active?.id ? 'active' : null }, player(group(id))),
          ),
        ),
      ),
      h(
        'ol',
        { class: 'packs' },
        packs.map(({ card, holder }, index) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                class: holder ? `pack open ${sportOf(card)}` : 'pack',
                disabled: !mine || step !== 'open' || Boolean(holder),
                'aria-label': holder
                  ? `Pack ${index + 1}, opened: ${cardNames[card]}`
                  : `Open pack ${index + 1}`,
                'data-key': `pack-${index}`,
                onclick: () => move({ type: 'open', pack: index }),
              },
              h('span', { class: 'slip' }, card && slip(card)),
              h('span', { class: 'foil' }, h('span', { class: 'pack-number' }, index + 1)),
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'hidden-cards' },
        waiting.length > 0 && [
          h('h3', {}, 'Still in the packs'),
          ...hidden.map(({ card, count }) =>
            h('p', {}, h('strong', {}, count), cardNames[card].toLowerCase()),
          ),
        ],
      ),
    ];
  },

  /** Tears the pack open before the group walks to its field. */
  async beforeMove({ root }, { card, pack, type }) {
    if (type !== 'open') return;
    const button = root.querySelector(`[data-key="pack-${pack}"]`);
    button.querySelector('.slip').replaceChildren(...slip(card));
    button.classList.add('tearing', sportOf(card));
    await wait(1400);
  },
};

/** The part of a card that sticks out of an opened pack. */
function slip(card) {
  const sport = h('span', {}, sportNames[sportOf(card)]);
  return card === 'keeper'
    ? [sport, h('span', { class: 'slip-duty' }, gloves(), 'keeper')]
    : [sport];
}
