// One card for every match day, newest first. Each one opens its replay.

import { act, ask, bib, formatDate, get, h, holdersOf, sportNames } from './base.js';

const note = document.querySelector('#note');

async function load() {
  try {
    const { account, days, games } = await get('history');
    note.textContent = days.length === 0 ? 'Match days appear here once they are played.' : '';
    document
      .querySelector('#days')
      .replaceChildren(...days.map((day) => dayCard(day, games, account === 'admin')));
  } catch (error) {
    note.textContent = error.message;
  }
}
load();

function dayCard(day, games, isAdmin) {
  const part = (options) =>
    new Date(`${day.date}T12:00`).toLocaleDateString('en-GB', options);
  return h(
    'li',
    { class: 'day' },
    h(
      'time',
      { class: 'day-date', datetime: day.date },
      part({ weekday: 'short' }),
      h('strong', {}, part({ day: 'numeric' })),
      part({ month: 'short', year: 'numeric' }),
    ),
    h(
      'div',
      { class: 'day-body' },
      h('h2', {}, day.title),
      h('p', {}, games.find(({ id }) => id === day.game).name),
      h(
        'div',
        { class: 'mini-fields' },
        Object.keys(sportNames).map((sport) => miniField(day, sport)),
      ),
      h(
        'div',
        { class: 'buttons' },
        h('a', { class: 'button', href: `/replay?day=${day.id}` }, 'Watch replay'),
        isAdmin &&
          h('button', { class: 'button danger', onclick: () => remove(day) }, 'Remove'),
      ),
    ),
  );
}

function miniField({ cards, groups }, sport) {
  return h(
    'ul',
    { class: `mini-field ${sport}`, 'aria-label': sportNames[sport] },
    holdersOf(cards, sport)
      .map((id) => groups.find((group) => group.id === id))
      .map((group) =>
        h(
          'li',
          {},
          bib(group),
          h('span', {}, group.name),
          cards[group.id] === 'keeper' && h('span', { class: 'mini-tag' }, 'Keeper'),
        ),
      ),
  );
}

async function remove({ date, id, title }) {
  const question = `Remove ${title}, ${formatDate(date)}, and its replay? This can't be undone.`;
  if ((await ask(question, 'Remove')) && (await act('removeResult', { id }))) load();
}
