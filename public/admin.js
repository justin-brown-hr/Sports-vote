// The admin panel: create a game, wait for the leads, start it. Below are the groups and their logins.

import { act, ask, bib, connect, h, listNames, notify } from './base.js';
import { countDown, prepareCountdown, stopOldCountdown } from './countdown.js';

const find = (selector) => document.querySelector(selector);
const gameForm = find('#create');
const rows = new Map(); // group id -> its row in the table

let state = null;
let isRenaming = false;
let saving = null; // the change that is being sent, if any

connect((newState) => {
  if (newState.account !== 'admin') {
    location.replace('/');
    return;
  }
  state = newState;
  find('main').hidden = false;
  fillPage();
  stopOldCountdown(state.match);
  if (state.match.isCreated) prepareCountdown();
  countDown(state.match, state.now - Date.now());
});

function fillPage() {
  fillGame();
  fillGroups();
}

/** Sends one change at a time. If it is refused, the saved values come back. */
async function save(action, body) {
  const previous = saving;
  const current = (async () => {
    await previous;
    return act(action, body);
  })();
  saving = current;
  const worked = await current;
  if (saving === current) saving = null;
  if (!worked) {
    document.activeElement?.blur();
    fillPage();
  }
}

function fillField(field, value) {
  if (field !== document.activeElement) field.value = value;
}

// ---------- The game ----------

function fillGame() {
  const { games, groups, match } = state;
  const isPlaying = match.phase === 'playing';
  const isWaiting = Boolean(match.isCreated) && !isRenaming;
  const missing = groups.filter(({ online }) => !online);
  const active = groups.filter(({ id }) => match.active.includes(id));

  let title = isRenaming ? 'Change the name' : 'New game';
  let now = 'Give the game a name. Then the group leads can get ready.';
  if (match.phase === 'finished') now = `${match.title} is over. The tickets are on every screen.`;
  if (isPlaying) {
    title = match.title;
    now = `${games.find(({ id }) => id === match.gameId).name}, waiting for ${listNames(active)}.`;
  } else if (isWaiting) {
    title = match.title;
    now =
      missing.length > 0
        ? `${groups.length - missing.length} of ${groups.length} groups are logged in.`
        : 'Everybody is here. You can start!';
  }
  find('#title').textContent = title;
  find('#now').textContent = now;

  gameForm.hidden = isPlaying || isWaiting;
  find('#save-game').textContent = isRenaming ? 'Save the name' : 'Create game';
  find('#lobby').hidden = isPlaying || !isWaiting;
  find('#stop').hidden = !isPlaying;
  find('#leads').replaceChildren(
    ...groups.map((group) =>
      h(
        'li',
        { class: group.online ? 'online' : null },
        bib(group),
        h('span', {}, group.name),
        h('span', { class: group.online ? 'status online' : 'status' }, group.online ? 'Ready' : 'Waiting'),
      ),
    ),
  );
}

gameForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await act('createGame', { title: gameForm.elements.title.value })) {
    isRenaming = false;
    gameForm.reset();
    fillGame();
  }
});

find('#rename').addEventListener('click', () => {
  isRenaming = true;
  gameForm.elements.title.value = state.match.title;
  fillGame();
  gameForm.elements.title.select();
});

find('#start').addEventListener('click', async ({ target }) => {
  const missing = state.groups.filter(({ online }) => !online);
  const question = `Not logged in yet: ${listNames(missing)}. The app moves for groups that are not here.`;
  if (missing.length > 0 && !(await ask(question, 'Start anyway'))) return;
  target.disabled = true;
  await act('startMatch');
  target.disabled = false;
});

find('#stop').addEventListener('click', async () => {
  const question = 'Stop this game? It is not saved, and you can start again.';
  if (await ask(question, 'Stop the game')) act('stopMatch');
});

// ---------- Groups and logins ----------

function fillGroups() {
  for (const group of state.groups) {
    if (!rows.has(group.id)) {
      rows.set(group.id, groupRow(group.id));
      find('#groups').append(rows.get(group.id).element);
    }
    rows.get(group.id).update(group);
  }
}

function groupRow(id) {
  const number = id.slice(1);
  const field = (name, label, props) =>
    h('input', {
      name,
      'aria-label': `${label}, group ${number}`,
      ...props,
      onchange: ({ target }) => save('changeGroup', { group: id, [name]: target.value }),
    });

  const picture = h('span');
  const color = field('color', 'Bib color', { type: 'color' });
  const name = field('name', 'Name', { maxlength: 24, autocomplete: 'off' });
  const loginId = field('loginId', 'Login ID', {
    maxlength: 30,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const status = h('span', { class: 'status' });

  const element = h(
    'tr',
    {},
    h('td', {}, h('label', { class: 'bib-picker', title: 'Change the color' }, picture, color)),
    h('td', {}, name),
    h('td', {}, loginId),
    h('td', {}, status),
  );

  function update(group) {
    picture.replaceChildren(bib(group));
    fillField(color, group.color);
    fillField(name, group.name);
    fillField(loginId, group.loginId);
    status.textContent = group.online ? 'Logged in' : 'Not logged in';
    status.classList.toggle('online', group.online);
  }

  return { element, update };
}

find('#own-password').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if (await act('changeAdminPassword', Object.fromEntries(new FormData(form)))) {
    form.reset();
    notify('Your password is changed.');
  }
});
