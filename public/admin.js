// The admin panel: the next match day, the groups and their logins. It works at any time,
// also while a game is running.

import { act, ask, bib, connect, h, listNames, notify } from './base.js';
import { gameViews } from './stage.js';

const find = (selector) => document.querySelector(selector);
const settingsForm = find('#settings');
const rows = new Map(); // group id -> its row in the table

let state = null;
let saving = null; // the change that is being sent, if any

connect((newState) => {
  if (newState.account !== 'admin') {
    location.replace('/');
    return;
  }
  state = newState;
  find('main').hidden = false;
  fillPage();
});

function fillPage() {
  fillSettings();
  fillGroups();
  fillNow();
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

function readField(field) {
  if (field.type === 'checkbox') return field.checked;
  return 'number' in field.dataset ? Number(field.value) : field.value;
}

function fillField(field, value) {
  if (field === document.activeElement && field.type !== 'radio') return;
  if (field.type === 'checkbox') field.checked = value;
  else if (field.type === 'radio') field.checked = field.value === String(value);
  else field.value = value;
}

// ---------- The next match day ----------

function fillSettings() {
  const { games, next } = state;
  if (find('#games').children.length === 0) {
    find('#games').append(
      ...[...games, { id: 'surprise', name: 'Surprise wheel' }].map(({ id, name }) =>
        h(
          'label',
          { class: 'choice' },
          h('input', { type: 'radio', name: 'game', value: id }),
          h('span', {}, h('strong', {}, name), h('small', {}, gameViews[id].summary)),
        ),
      ),
    );
  }
  for (const field of settingsForm.elements) {
    if (field.name) fillField(field, next[field.name]);
  }
  for (const row of settingsForm.querySelectorAll('[data-game]')) {
    row.hidden = ![row.dataset.game, 'surprise'].includes(next.game);
  }
}

settingsForm.addEventListener('submit', (event) => event.preventDefault());
settingsForm.addEventListener('change', ({ target }) => {
  save('changeSettings', { [target.name]: readField(target) });
});

find('#start').addEventListener('click', async () => {
  if (saving && !(await saving)) return; // A change was refused, so let the admin look first.
  act('startMatch');
});

// ---------- The game that is running ----------

function fillNow() {
  const { games, groups, match } = state;
  const isPlaying = match.phase === 'playing';
  const waiting = groups.filter(({ id }) => match.active.includes(id));
  const texts = {
    lobby: 'No game is running.',
    playing: `${games.find(({ id }) => id === match.gameId)?.name}, waiting for ${listNames(waiting)}.`,
    finished: 'The game is over. The tickets are on every screen and in the history.',
  };
  find('#now').textContent = texts[match.phase];
  find('#stop').hidden = !isPlaying;
  find('#start').disabled = isPlaying;
  find('#start').textContent = isPlaying ? 'A game is running' : 'Start the game';

  const missing = groups.filter(({ hasPassword }) => !hasPassword);
  const online = groups.filter((group) => group.online).length;
  find('#ready').textContent =
    missing.length > 0
      ? `No password yet: ${listNames(missing)}. Their leads can't log in.`
      : `${online} of ${groups.length} leads are logged in.`;
}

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
      onchange: ({ target }) => save('changeGroup', { group: id, [name]: readField(target) }),
    });

  const picture = h('span');
  const color = field('color', 'Bib color', { type: 'color' });
  const name = field('name', 'Name', { maxlength: 24, autocomplete: 'off' });
  const loginId = field('loginId', 'Login ID', {
    maxlength: 30,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const passwordButton = h('button', {
    type: 'button',
    class: 'button small',
    onclick: () => askPassword(id),
  });
  const status = h('span', { class: 'status' });

  const element = h(
    'tr',
    {},
    h('td', {}, h('label', { class: 'bib-picker', title: 'Change the color' }, picture, color)),
    h('td', {}, name),
    h('td', {}, loginId),
    h('td', {}, h('span', { class: 'password' }, passwordButton, status)),
  );

  function update(group) {
    picture.replaceChildren(bib(group));
    fillField(color, group.color);
    fillField(name, group.name);
    fillField(loginId, group.loginId);
    passwordButton.textContent = group.hasPassword ? 'New password' : 'Set password';
    status.textContent = group.online ? 'Logged in' : group.hasPassword ? '' : 'None yet';
    status.classList.toggle('online', group.online);
  }

  return { element, update };
}

function askPassword(id) {
  const { name, loginId, online } = state.groups.find((group) => group.id === id);
  const input = h('input', {
    name: 'password',
    value: suggestPassword(),
    minlength: 8,
    maxlength: 100,
    required: true,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const close = () => dialog.close();
  const form = h(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        if (await act('setGroupPassword', { group: id, password: input.value })) {
          form.replaceWith(loginDetails(name, loginId, input.value, close));
        }
      },
    },
    h('h2', {}, `Password for ${name}`),
    h('label', { class: 'row' }, 'New password', input, h('small', {}, 'At least 8 characters.')),
    online && h('p', { class: 'hint' }, 'The lead is logged in now and will be logged out.'),
    h(
      'div',
      { class: 'buttons' },
      h('button', { class: 'button main' }, 'Save password'),
      h('button', { type: 'button', class: 'button', onclick: close }, 'Go back'),
    ),
  );
  const dialog = h('dialog', { class: 'dialog', onclose: () => dialog.remove() }, form);
  document.body.append(dialog);
  dialog.showModal();
  input.select();
}

function loginDetails(name, loginId, password, close) {
  return h(
    'div',
    {},
    h('h2', {}, `Give this to the lead of ${name}`),
    h(
      'dl',
      { class: 'login-details' },
      h('dt', {}, 'Login ID'),
      h('dd', {}, loginId),
      h('dt', {}, 'Password'),
      h('dd', {}, password),
    ),
    h('p', { class: 'hint' }, "The app can't show this password again. You can always set a new one."),
    h('button', { type: 'button', class: 'button main', onclick: close }, 'Done'),
  );
}

const words =
  'corner whistle jersey captain stadium referee header striker setter libero spike serve rally pitch bench medal'.split(
    ' ',
  );

function suggestPassword() {
  const [first, second, number] = crypto.getRandomValues(new Uint32Array(3));
  const digits = String(number % 10_000).padStart(4, '0');
  return `${words[first % words.length]}-${words[second % words.length]}-${digits}`;
}

find('#own-password').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if (await act('changeAdminPassword', Object.fromEntries(new FormData(form)))) {
    form.reset();
    notify('Your password is changed.');
  }
});
