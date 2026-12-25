// Transfer Deadline Day on the page. Until the bids are opened, the server only sends a
// group its own bid.

import { bib, cardNames, gloves, h, holdersOf, listNames, player, svg, wait } from './base.js';

let form = null; // this group's bid form, kept while other bids come in
let formOf = null; // the match it belongs to

export const deadline = {
  summary: 'Bid coins on a card in secret. The highest bids get their card.',
  rules: () => [
    'Choose the card you want and bid coins on it in secret.',
    'The three highest bids get their card and pay. The other cards are dealt.',
    'Your coins have to last the whole month.',
  ],

  slots: ({ tickets }, sport) => holdersOf(tickets, sport),

  message({ active, match, mine }) {
    if (mine) return `${active.name}, make your bid`;
    const { bids, purses } = match.game;
    return `${Object.keys(bids).length} of ${Object.keys(purses).length} bids are sealed`;
  },

  actions({ active, match, mine, move }) {
    if (!mine) return [];
    if (formOf !== match.id) {
      form = bidForm(match.game.choices, match.game.purses[active.id], move);
      formOf = match.id;
    }
    return [form];
  },

  bench({ group, match }) {
    const { bids, purses } = match.game;
    return [
      h(
        'ol',
        { class: 'lineup' },
        Object.keys(purses).map((id) =>
          h(
            'li',
            { 'data-group': id },
            match.tickets[id] ? bib(group(id)) : player(group(id)),
            h('span', { class: 'name' }, group(id).name),
            h('span', { class: 'bid' }, bids[id] ? envelope() : `${purses[id]} coins left`),
          ),
        ),
      ),
    ];
  },

  /** Opens the envelopes one by one, from the lowest bid to the highest. */
  async beforeMove({ root, say }, move, { groups, match }) {
    if (match.phase !== 'finished') return;
    const { bids, won } = match.game;
    const lineup = root.querySelector('.lineup');
    const placeOf = (id) => lineup.querySelector(`[data-group="${id}"] .bid`);
    const ids = Object.keys(bids).sort((a, b) => bids[a].coins - bids[b].coins);

    for (const id of ids) placeOf(id).replaceChildren(envelope());
    say(move.type === 'timeUp' ? 'Time is up. The bids are opened' : 'All bids are in');
    await wait(1500);
    for (const id of ids) {
      placeOf(id).replaceChildren(openBid(bids[id], won.includes(id)));
      await wait(850);
    }

    lineup.classList.add('decided');
    const winners = groups.filter(({ id }) => won.includes(id));
    if (winners.length === 0) say('No bids today, so the cards are dealt');
    else say(`${listNames(winners)} ${winners.length === 1 ? 'gets' : 'get'} the card they bid on`);
    await wait(3500);
  },
};

function bidForm(choices, purse, move) {
  const onsubmit = (event) => {
    event.preventDefault();
    const { card, coins } = Object.fromEntries(new FormData(event.target));
    move({ type: 'bid', card, coins: Number(coins) });
  };
  return h(
    'form',
    { class: 'bid-form', onsubmit },
    h(
      'div',
      { class: 'segments cards', role: 'radiogroup', 'aria-label': 'Card' },
      choices.map((card) =>
        h(
          'label',
          { class: card },
          h('input', { type: 'radio', name: 'card', value: card, required: true }),
          h('span', {}, card === 'keeper' && gloves(), cardNames[card]),
        ),
      ),
    ),
    h(
      'label',
      { class: 'coins' },
      h('input', {
        type: 'number',
        name: 'coins',
        min: 0,
        max: purse,
        value: 0,
        required: true,
      }),
      `of ${purse} coins`,
    ),
    h('button', { class: 'button main' }, 'Seal the bid'),
  );
}

function openBid({ card, coins }, isWon) {
  if (!card) return h('span', { class: 'wish missed' }, 'No bid');
  return h(
    'span',
    { class: `wish ${card} ${isWon ? 'won' : 'missed'}` },
    h('strong', {}, coins),
    card === 'keeper' ? [gloves(), 'Keeper'] : cardNames[card],
  );
}

function envelope() {
  return svg(
    'svg',
    { class: 'envelope', viewBox: '0 0 100 60', role: 'img', 'aria-label': 'Sealed bid' },
    svg('rect', { width: 100, height: 60, rx: 4, fill: '#eef1ec' }),
    svg('path', {
      d: 'M2 58L40 28M98 58L60 28',
      stroke: '#b9c4bb',
      'stroke-width': 2,
    }),
    svg('path', { d: 'M0 4Q0 0 4 0H96Q100 0 100 4L50 38Z', fill: '#d5dcd4' }),
    svg('circle', { cx: 50, cy: 35, r: 10, fill: '#c01f38' }),
  );
}
