// Helpers shared by every page.

export const sportNames = { football: 'Football', volleyball: 'Volleyball' };
export const cardNames = {
  volleyball: 'Volleyball',
  football: 'Football',
  keeper: 'Football (keeper)',
};

/** Keeper cards are football cards too. Their groups also bring a goalkeeper. */
export const sportOf = (card) => (card === 'keeper' ? 'football' : card);

/** The ids of the groups that play a sport, in the order they got their cards. */
export const holdersOf = (tickets, sport) =>
  Object.keys(tickets).filter((id) => sportOf(tickets[id]) === sport);

/** True on PCs where animations are turned off. Show each step there, but without movement. */
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Creates an HTML element: h('button', { class: 'main', onclick: start }, 'Start'). */
export function h(tag, props, ...children) {
  return fill(document.createElement(tag), props, children);
}

/** Creates an SVG element in the same way. */
export function svg(tag, props, ...children) {
  return fill(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children);
}

function fill(element, props, children) {
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name === 'style') {
      for (const [key, setting] of Object.entries(value)) element.style.setProperty(key, setting);
    } else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat(2).filter((child) => child || child === 0));
  return element;
}

const bibShape =
  'M28 6H40C42 21 58 21 60 6H72C72 27 80 37 92 41V100Q92 106 86 106H14Q8 106 8 100V41C20 37 28 27 28 6Z';

/** A training bib in the group's color, with its number. */
export function bib({ id, color }) {
  return svg(
    'svg',
    { class: 'bib', viewBox: '0 0 100 112', 'aria-hidden': 'true' },
    svg('path', { class: 'bib-shape', d: bibShape, fill: color }),
    svg('text', { x: 50, y: 88, fill: isLight(color) ? '#17211c' : '#ffffff' }, id.slice(1)),
  );
}

/** The outline of a bib, for a place that is still free. */
export function emptyBib() {
  return svg(
    'svg',
    { class: 'bib free', viewBox: '0 0 100 112', 'aria-hidden': 'true' },
    svg('path', { class: 'bib-shape', d: bibShape }),
  );
}

/** A bib that glides to its new place when the page changes. Show it once per group. */
export function player(group) {
  const style = { 'view-transition-name': `bib-${group.id}` };
  return h('span', { class: 'player', style }, bib(group));
}

export function gloves() {
  return svg(
    'svg',
    { class: 'gloves', viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svg('path', {
      d: 'M7 11V5a1.5 1.5 0 0 1 3 0V3a1.5 1.5 0 0 1 3 0v1a1.5 1.5 0 0 1 3 0v2.500a1.500 1.500 0 0 1 3 0V14c0 2-.8 3-1.500 4H8.500C7 16.500 4.500 14 3.200 11.800a1.500 1.500 0 0 1 2.500-1.600ZM8.500 19.500h9V22h-9Z',
    }),
  );
}

function isLight(color) {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  return 0.299 * red + 0.587 * green + 0.114 * blue > 150;
}

export const listNames = (groups) =>
  new Intl.ListFormat('en').format(groups.map(({ name }) => name));

export function formatDate(date) {
  return new Date(`${date}T12:00`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

async function request(address, options) {
  const response = await fetch(`/api/${address}`, options).catch(() => null);
  if (!response) throw new Error("The server can't be reached right now.");
  if (response.status === 204) return null;
  const answer = await response.json().catch(() => ({ error: 'The server has a problem.' }));
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

export const get = (address) => request(address);

export const post = (action, body = {}) =>
  request(action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

let actedAt = 0;

/** Sends an action. If the server refuses it, shows why and returns false. */
export async function act(action, body) {
  try {
    await post(action, body);
    actedAt = Date.now();
    askForNews();
    return true;
  } catch (error) {
    notify(error.message);
    return false;
  }
}

export function notify(message) {
  document.querySelector('.notice')?.remove();
  const notice = h('p', { class: 'notice', role: 'alert' }, message);
  // An open dialog covers the page, so the message has to go inside it.
  (document.querySelector('dialog[open]') ?? document.body).append(notice);
  setTimeout(() => notice.remove(), 6000);
}

let askForNews = () => {}; // does nothing on pages that don't connect

const QUIET_AFTER = 30 * 60_000;
const BREAK_AFTER = 8 * 60 * 60_000;

/**
 * Calls onState now and after every change. The page asks for news about once a second during
 * a game or before its start, and every five seconds otherwise. If nothing happens for half an hour, it asks less
 * often, and after eight hours it stops until somebody comes back. Otherwise, forgotten pages
 * could use up Vercel's free plan.
 */
export function connect(onState) {
  let tag = ''; // of the state on this page
  let savedAt = 0; // the time of that state
  let account = null;
  let isBusy = false; // during a game, or while everybody waits for its start
  let askedAt = 0;
  let activeAt = Date.now(); // the last change, or the last time somebody used the page
  let failures = 0;
  let isAsking = false;
  let askAgain = false;

  askForNews = async () => {
    if (isAsking) {
      askAgain = true; // The answer that is on its way may already be too old.
      return;
    }
    isAsking = true;
    askedAt = Date.now();
    let state = null;
    try {
      state = await get(`state?have=${tag}`);
      failures = 0;
      showBanner(null);
    } catch (error) {
      failures += 1;
      if (failures > 1 || !tag) showBanner(`${error.message} Trying again…`, 'problem');
    }
    isAsking = false;
    // Another server can be a moment behind. The page never goes back to an older state.
    if (state && state.savedAt >= savedAt) {
      savedAt = state.savedAt;
      tag = state.tag;
      account = state.account;
      isBusy = state.match.phase === 'playing' || Boolean(state.match.isCreated);
      activeAt = askedAt;
      onState(state);
    }
    if (askAgain) {
      askAgain = false;
      askForNews();
    }
  };

  function askWhenDue() {
    const idle = Date.now() - activeAt;
    if (idle > BREAK_AFTER) {
      showBanner('This page is taking a break. Click anywhere to go on.');
      return;
    }
    let pause = 5000;
    if (isBusy) pause = document.hidden ? 3000 : 900;
    // The next answer can come from another server, which hears of an action a moment later.
    if (Date.now() - actedAt < 3000) pause = 900;
    // Whoever is logged in should still see the start of a game in time.
    if (idle > QUIET_AFTER) pause = account ? 20_000 : 60_000;
    if (Date.now() - askedAt >= pause) askForNews();
  }

  new Worker('/ticker.js').addEventListener('message', askWhenDue);
  for (const event of ['pointerdown', 'pointermove', 'keydown', 'visibilitychange']) {
    document.addEventListener(event, () => {
      activeAt = Date.now();
    });
  }
  askForNews();
}

/** Shows a message at the top of the page until it is replaced, or removed with null. */
function showBanner(text, kind = '') {
  const shown = document.querySelector('.banner');
  if (shown?.textContent === text) return;
  shown?.remove();
  if (text) document.body.append(h('p', { class: `banner ${kind}`, role: 'alert' }, text));
}

/** Shows the name and date of the match day in the top bar. */
export function showTitle({ date, title }) {
  document.querySelector('.match-title').textContent = date
    ? `${title}, ${formatDate(date)}`
    : title;
}

document.querySelector('[data-logout]')?.addEventListener('click', async () => {
  if (await act('logout')) location.replace('/');
});

/** Asks before something that can't be undone. */
export function ask(question, yes) {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      {
        class: 'dialog',
        onclose: () => {
          resolve(dialog.returnValue === 'yes');
          dialog.remove();
        },
      },
      h(
        'form',
        { method: 'dialog' },
        h('p', {}, question),
        h(
          'div',
          { class: 'buttons' },
          h('button', { class: 'button danger', value: 'yes' }, yes),
          h('button', { class: 'button', value: 'no', autofocus: true }, 'Go back'),
        ),
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}
