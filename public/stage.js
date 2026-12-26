// Draws a match day: the two fields, the message board, and the bench with the game.
// New moves are animated one after another, so everyone can follow them.

import {
  act,
  bib,
  calm,
  emptyBib,
  gloves,
  h,
  holdersOf,
  player,
  sportNames,
  sportOf,
} from './base.js';
import { countDown, prepareCountdown, stopOldCountdown } from './countdown.js';
import { deadline } from './deadline.js';
import { packs } from './packs.js';
import { shootout } from './shootout.js';
import { spinWheel } from './wheel.js';

/**
 * How each game looks. Every game has a summary, rules, slots, message, actions and
 * bench. It can also have a scene that replaces the two fields, and beforeMove for an
 * animation that plays before a move is shown.
 */
export const gameViews = {
  packs,
  shootout,
  deadline,
  // Only shown before a game. Once it starts, the wheel has picked a real one.
  surprise: {
    summary: 'A wheel picks the game, but never the same one twice in a row.',
    rules: ({ games }) => games.map(({ id, name }) => `${name}: ${gameViews[id].summary}`),
    slots: ({ tickets }, sport) => holdersOf(tickets, sport),
  },
};

/** Calls onShown with a state once it is fully on the page. */
export function createStage(root, { onShown = () => {} } = {}) {
  const fields = h('div', { class: 'fields' });
  const message = h('p', { class: 'message', 'aria-live': 'polite' });
  const actions = h('div', { class: 'actions' });
  const clock = h('span', { class: 'clock', role: 'timer' });
  const bench = h('div', { class: 'bench' });
  root.append(fields, h('div', { class: 'board' }, message, actions, clock), bench);

  let shown = null;
  let ready = Promise.resolve(); // done when everything so far is on the page
  let clockOffset = 0; // server time minus this PC's time

  /** Shows a state after the earlier ones. The promise is done when it is on the page. */
  function update(state) {
    clockOffset = state.now - Date.now();
    stopOldCountdown(state.match);
    if (state.match.isCreated) prepareCountdown();
    ready = ready
      .then(() => show(state))
      .then(() => onShown(state))
      .catch((error) => console.error(error));
    return ready;
  }

  async function show(state) {
    const before = shown;
    shown = state;
    const { match } = state;
    const counted = await countDown(match, clockOffset);
    const still = !(before || counted) || document.hidden;

    // The countdown can also be the first thing a page shows.
    const justStarted =
      counted || (before?.match.phase === 'lobby' && match.phase === 'playing');
    if (justStarted && match.wheel && !still) {
      const onWheel = state.games.filter(({ id }) => match.wheel.includes(id));
      await spinWheel(root, onWheel, match.gameId);
    }

    // If several moves came in at once, only the last one is animated. After a longer gap, just
    // show how things stand now.
    const moves = before?.match.phase === 'playing' ? match.log.slice(before.match.log.length) : [];
    if (still || moves.length === 0 || moves.length > 3) {
      draw(state);
      return;
    }
    if (match.phase === 'finished') setChildren(actions, []);
    await gameViews[match.gameId].beforeMove?.({ root, say }, moves.at(-1), state);
    if (bibsMove(before.match, match)) await glide(() => draw(state));
    else draw(state);
  }

  function draw(state) {
    const { account, groups, match } = state;
    const game = gameViews[match.gameId];
    const group = (id) => groups.find((one) => one.id === id);
    const mine = match.active.includes(account);
    const active = group(mine ? account : match.active[0]);
    const view = { ...state, active, group, mine, move };
    const { bench: benchOf, message: messageOf } = phases[match.phase];
    const focused = root.contains(document.activeElement)
      ? document.activeElement.dataset.key
      : null;

    root.dataset.phase = match.phase;
    const isPlaying = match.phase === 'playing';
    const scene = isPlaying && game.scene?.(view);
    const bothFields = () => Object.keys(sportNames).map((sport) => field(view, game, sport));
    setChildren(fields, scene ? [scene] : bothFields());
    say(messageOf(view, game));
    setChildren(actions, isPlaying ? game.actions(view) : []);
    setChildren(bench, benchOf(view, game));

    if (focused) root.querySelector(`[data-key="${focused}"]`)?.focus();
    showClock();
  }

  function say(text) {
    if (message.textContent !== text) message.textContent = text;
  }

  /** Sends a move. One click is one move, so all buttons wait for the answer. */
  async function move(action) {
    const buttons = [...root.querySelectorAll('button:enabled')];
    for (const button of buttons) button.disabled = true;
    const worked = await act('play', { move: action });
    if (!worked) for (const button of buttons) button.disabled = false;
    return worked;
  }

  function showClock() {
    const { phase, turnEndsAt } = shown?.match ?? {};
    const running = phase === 'playing' && turnEndsAt;
    const left = running ? turnEndsAt - clockOffset - Date.now() : 0;
    const seconds = Math.max(0, Math.ceil(left / 1000));
    const digits = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    clock.textContent = running ? digits : '';
    clock.classList.toggle('hurry', Boolean(running) && seconds <= 5);
  }
  setInterval(showClock, 250);

  return { update };
}

/** Leaves elements alone that are already in place, so nobody loses what they type. */
function setChildren(parent, children) {
  const isSame = (child, index) => parent.childNodes[index] === child;
  if (parent.childNodes.length !== children.length || !children.every(isSame)) {
    parent.replaceChildren(...children);
  }
}

/** Bibs move when a group gets a card, or when the game goes to its next step. */
function bibsMove(before, after) {
  const placesOf = ({ game, tickets }) => JSON.stringify([game?.step, tickets]);
  return placesOf(before) !== placesOf(after);
}

/** Changes the page and lets the bibs glide to their new places. */
async function glide(change) {
  if (!document.startViewTransition || calm.matches) change();
  else await document.startViewTransition(change).finished;
}

const phases = {
  lobby: {
    message: ({ match }) =>
      match.isCreated
        ? 'Waiting for the team lead to start'
        : 'Waiting for the team lead to create a game',
    bench: (view, game) => [
      h(
        'ul',
        { class: 'squad' },
        view.groups
          .filter(({ id }) => !view.match.tickets[id])
          .map((group) =>
            h(
              'li',
              { class: group.online ? 'online' : null },
              player(group),
              h('span', { class: 'name' }, group.name),
              group.online && h('span', { class: 'here' }, 'Ready'),
            ),
          ),
      ),
      h(
        'ol',
        { class: 'rules' },
        game.rules(view).map((rule) => h('li', {}, rule)),
      ),
    ],
  },
  playing: {
    message: (view, game) => game.message(view),
    bench: (view, game) => game.bench(view),
  },
  finished: {
    message: () => 'The tickets are out',
    bench({ groups, match }) {
      const order = ['football', 'keeper', 'volleyball'];
      const place = ({ id }) => order.indexOf(match.tickets[id]);
      const sorted = [...groups].sort((a, b) => place(a) - place(b));
      return [h('ul', { class: 'tickets' }, sorted.map((group) => ticket(group, match)))];
    },
  },
};

function field({ group, match }, game, sport) {
  const holders = game.slots(match, sport).map(group);
  const slots = [0, 1, 2].map((place) => {
    const holder = holders[place];
    if (!holder) return h('li', { class: 'slot' }, emptyBib());
    return h(
      'li',
      { class: match.active.includes(holder.id) ? 'slot active' : 'slot' },
      player(holder),
      h('span', { class: 'name' }, holder.name),
      match.tickets[holder.id] === 'keeper' && h('span', { class: 'tag' }, gloves(), 'Keeper'),
    );
  });
  return h(
    'section',
    { class: `field ${sport}` },
    h('h2', {}, sportNames[sport]),
    h('ul', { class: 'slots' }, slots),
  );
}

function ticket(group, match) {
  const card = match.tickets[group.id];
  const sport = sportOf(card);
  const paid = match.game?.paid?.[group.id];
  return h(
    'li',
    { class: `ticket ${sport}` },
    h('span', { class: 'stub' }, bib(group)),
    h(
      'span',
      { class: 'details' },
      h('strong', {}, sportNames[sport]),
      h('span', {}, group.name),
      card === 'keeper' && h('span', { class: 'duty' }, gloves(), 'Bring a goalkeeper'),
      paid && h('small', {}, `Paid ${paid} coins`),
    ),
  );
}
