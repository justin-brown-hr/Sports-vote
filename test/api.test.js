// The whole API, once with its files in a folder on a PC and once on Vercel.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createApp } from '../src/app.js';
import { openFolder } from '../src/disk-files.js';
import { createGame, startMatch } from '../src/match.js';
import { openStore } from '../src/store.js';
import { fakeVercel } from './fake-vercel.js';
import { groupIds, seededRandom, sixCards } from './support.js';

const folder = mkdtempSync(path.join(tmpdir(), 'sports-vote-'));
after(() => rmSync(folder, { recursive: true }));

const gabriel = { loginId: 'Gabriel', password: 'gabriel' };

/** What openStore needs. Every app that starts with the same storage sees the same data. */
const storages = {
  'on a PC': () => ({ files: openFolder(mkdtempSync(path.join(folder, 'app-'))) }),
  'on Vercel': fakeVercel,
};

function startApp(storage) {
  const store = openStore(storage);
  const answer = createApp({ store, random: seededRandom(5) });

  /** Acts like one browser: it keeps its own cookie. */
  function browser({ address = '203.0.113.5', cookie = '' } = {}) {
    async function send(place, request) {
      const headers = { cookie, 'x-forwarded-for': address, ...request.headers };
      const url = `https://sports.example/api/${place}`;
      const response = await answer(new Request(url, { ...request, headers }));
      const [newCookie] = response.headers.getSetCookie();
      if (newCookie) cookie = newCookie.split(';')[0];
      const data = response.status === 204 ? {} : await response.json();
      return { ...data, status: response.status, newCookie };
    }
    return {
      get cookie() {
        return cookie;
      },
      get: (place) => send(place, {}),
      post: (action, body = {}, headers = {}) =>
        send(action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(body),
        }),
      state: () => send('state', {}),
    };
  }

  return { browser, store };
}

async function startWithAdmin(storage) {
  const app = startApp(storage);
  const admin = app.browser();
  assert.equal((await admin.post('login', gabriel)).status, 200);
  return { ...app, admin };
}

/** Usually the wheel picks the game. */
const startPacks = ({ store }) =>
  store.update((db) => {
    createGame(db, 'Tuesday');
    db.next.settings.game = 'packs';
    startMatch(db, seededRandom(5));
  });

async function logInLead({ admin, browser }, group) {
  const lead = browser();
  const { loginId } = (await admin.state()).groups.find(({ id }) => id === group);
  assert.equal((await lead.post('login', { loginId })).status, 200);
  return lead;
}

for (const [place, prepare] of Object.entries(storages)) {
  const testApp = (name, run) => test(`${name} (${place})`, () => run(prepare()));

  testApp('a new app has one admin, who can log in right away', async (storage) => {
    const { browser } = startApp(storage);
    const admin = browser();
    assert.equal((await admin.state()).account, null);
    assert.equal((await browser().post('login', { ...gabriel, password: 'Gabriel' })).status, 401);
    assert.equal((await admin.post('login', gabriel)).status, 200);
    assert.equal((await admin.state()).account, 'admin');
    const setup = await browser().post('setup', { loginId: 'thief', password: 'let me in please' });
    assert.equal(setup.status, 404, 'nobody can create another admin');
  });

  testApp('a lead logs in with just the login ID', async (storage) => {
    const { admin, browser } = await startWithAdmin(storage);
    await admin.post('changeGroup', { group: 'g2', name: 'Tigers', loginId: 'tina' });

    const lead = browser();
    for (const loginId of ['group2', '', undefined]) {
      assert.equal((await lead.post('login', { loginId })).status, 401);
    }
    assert.equal((await lead.post('login', { loginId: 'Tina', password: '' })).status, 200);
    const state = await lead.state();
    assert.equal(state.account, 'g2');
    assert.equal(state.groups[1].name, 'Tigers');

    await lead.post('logout');
    assert.equal((await lead.state()).account, null);
  });

  testApp('the admin cannot log in without the password', async (storage) => {
    const { browser } = startApp(storage);
    for (const password of ['', null, undefined]) {
      assert.equal((await browser().post('login', { ...gabriel, password })).status, 401);
    }
  });

  testApp('group logins neither use up tries nor allow more of them', async (storage) => {
    const { browser } = startApp(storage);
    const logIns = groupIds.map((id) => browser().post('login', { loginId: `group${id[1]}` }));
    for (const { status } of await Promise.all(logIns)) assert.equal(status, 200);
    for (let i = 0; i < 5; i++) {
      assert.equal((await browser().post('login', { ...gabriel, password: 'x' })).status, 401);
      if (i < 4) assert.equal((await browser().post('login', { loginId: 'group1' })).status, 200);
    }
    assert.match((await browser().post('login', gabriel)).error, /Too many tries/);
  });

  testApp('password guessing is stopped after five tries from one address', async (storage) => {
    const { browser } = await startWithAdmin(storage);
    const guess = (password) => browser().post('login', { ...gabriel, password });
    const answers = await Promise.all(['a', 'b', 'c', 'd', 'e'].map(guess));
    assert.ok(answers.every(({ status }) => status === 401));
    assert.match((await guess(gabriel.password)).error, /Too many tries/);
    const elsewhere = browser({ address: '203.0.113.6' });
    assert.equal((await elsewhere.post('login', gabriel)).status, 200);
  });

  testApp('on an HTTPS page, the login cookie is only sent over HTTPS', async (storage) => {
    const { browser } = await startWithAdmin(storage);
    const secure = await browser().post('login', gabriel, { Origin: 'https://sports.example' });
    assert.match(secure.newCookie, /; Secure;/);
    const plain = await browser().post('login', gabriel, { Origin: 'http://localhost:3000' });
    assert.doesNotMatch(plain.newCookie, /Secure/);
  });

  testApp('two accounts cannot share a login ID', async (storage) => {
    const { admin } = await startWithAdmin(storage);
    for (const loginId of ['group1', 'GROUP1', 'gabriel']) {
      const answer = await admin.post('changeGroup', { group: 'g2', loginId });
      assert.match(answer.error, /already in use/);
    }
  });

  testApp('only the admin uses the admin actions, and only leads play', async (storage) => {
    const app = await startWithAdmin(storage);
    const lead = await logInLead(app, 'g1');
    const adminActions = [
      'createGame',
      'changeGroup',
      'changeAdminPassword',
      'startMatch',
      'stopMatch',
      'removeResult',
    ];
    for (const action of adminActions) {
      assert.equal((await lead.post(action)).status, 403, action);
      assert.equal((await app.browser().post(action)).status, 403, action);
    }
    for (const action of ['play', 'useSwitchCard', 'takeBackSwitchCard']) {
      assert.equal((await app.admin.post(action)).status, 403, action);
      assert.equal((await app.browser().post(action)).status, 401, action);
    }
    assert.equal((await app.admin.post('constructor')).status, 404);
  });

  testApp('everybody can choose a login ID, but nobody sees passwords', async (storage) => {
    const app = await startWithAdmin(storage);
    const lead = await logInLead(app, 'g1');
    for (const state of [await app.admin.state(), await lead.state(), await app.browser().state()]) {
      assert.equal(state.adminId, 'Gabriel');
      assert.equal(state.groups[0].loginId, 'group1');
      assert.doesNotMatch(JSON.stringify(state), /password|sessions/);
    }
  });

  testApp('a page only gets the state when something changed', async (storage) => {
    const { admin, browser } = await startWithAdmin(storage);
    const { tag } = await browser().state();
    assert.equal((await browser().get(`state?have=${tag}`)).status, 204);
    await admin.post('createGame', { title: 'Friday' });
    const news = await browser().get(`state?have=${tag}`);
    assert.equal(news.status, 200);
    assert.equal(news.match.title, 'Friday');
  });

  testApp('the admin sees which leads have a page open', async (storage) => {
    const app = await startWithAdmin(storage);
    const lead = await logInLead(app, 'g3');
    await lead.state();
    const { groups } = await app.admin.state();
    const online = groups.filter((group) => group.online).map(({ id }) => id);
    assert.deepEqual(online, ['g3']);
  });

  testApp('a lead can only play for their own group', async (storage) => {
    const app = await startWithAdmin(storage);
    const leads = { g1: await logInLead(app, 'g1'), g2: await logInLead(app, 'g2') };
    await startPacks(app);
    const [active] = (await app.admin.state()).match.active;
    const waiting = active === 'g1' ? 'g2' : 'g1';
    const move = { type: 'open', pack: 0 };
    const answer = await leads[waiting].post('play', { group: active, move });
    assert.match(answer.error, /isn't your turn/);
    assert.deepEqual((await app.admin.state()).match.active, [active]);
  });

  testApp('six leads play a match day, which is stored with a replay', async (storage) => {
    const app = await startWithAdmin(storage);
    const leads = {};
    for (const id of groupIds) leads[id] = await logInLead(app, id);
    await startPacks(app);

    let { match } = await app.admin.state();
    while (match.phase === 'playing') {
      const [id] = match.active;
      const [other] = match.game.swapTargets;
      const pack = match.game.packs.findIndex(({ holder }) => !holder);
      const move = other ? { type: 'swap', with: other } : { type: 'open', pack };
      assert.equal((await leads[id].post('play', { move })).status, 200);
      ({ match } = await app.admin.state());
    }
    assert.deepEqual(Object.values(match.tickets).sort(), sixCards);

    const spectator = app.browser();
    const { days } = await spectator.get('history');
    assert.equal(days.length, 1);
    assert.deepEqual([days[0].title, days[0].date], ['Tuesday', match.date]);
    assert.deepEqual(days[0].cards, match.tickets);

    const replay = await spectator.get(`replay/${days[0].id}`);
    assert.equal(replay.frames.length, match.log.length + 2);
    assert.deepEqual(replay.frames.at(-1).tickets, match.tickets);

    await app.admin.post('removeResult', { id: days[0].id });
    assert.deepEqual((await spectator.get('history')).days, []);
    assert.equal((await spectator.get(`replay/${days[0].id}`)).status, 404);
    assert.equal(await app.store.readReplay(days[0].replayId), null);
  });

  testApp('only replays from the history can be opened', async (storage) => {
    const { browser } = await startWithAdmin(storage);
    for (const id of ['', 'nothing', '..%2Fdata', '%00']) {
      assert.equal((await browser().get(`replay/${id}`)).status, 404, id);
    }
  });

  testApp('a new login ID logs the lead out, a new name does not', async (storage) => {
    const app = await startWithAdmin(storage);
    const lead = await logInLead(app, 'g5');
    assert.equal((await lead.state()).account, 'g5');
    await app.admin.post('changeGroup', { group: 'g5', name: 'Lions' });
    assert.equal((await lead.state()).account, 'g5');
    await app.admin.post('changeGroup', { group: 'g5', loginId: 'lions' });
    assert.equal((await lead.state()).account, null);
  });

  testApp('the admin needs the current password to change it', async (storage) => {
    const { admin, browser } = await startWithAdmin(storage);
    const otherPc = browser();
    await otherPc.post('login', gabriel);
    assert.equal((await otherPc.state()).account, 'admin');

    const password = 'battery staple';
    const wrong = await admin.post('changeAdminPassword', { current: 'nope', password });
    assert.match(wrong.error, /current password/);
    await admin.post('changeAdminPassword', { current: gabriel.password, password });
    assert.equal((await admin.state()).account, 'admin');
    assert.equal((await otherPc.state()).account, null);
    assert.equal((await otherPc.post('login', { ...gabriel, password })).status, 200);
  });

  testApp('the admin can change groups during a game, but not create another one', async (storage) => {
    const { admin } = await startWithAdmin(storage);
    assert.match((await admin.post('startMatch')).error, /Create a game first/);
    await admin.post('createGame', { title: 'Tuesday' });
    assert.equal((await admin.post('startMatch')).status, 200);
    assert.match((await admin.post('createGame', { title: 'Friday' })).error, /already running/);
    assert.equal((await admin.post('changeGroup', { group: 'g4', name: 'Lions' })).status, 200);
    const { groups, match } = await admin.state();
    assert.deepEqual([match.phase, match.title], ['playing', 'Tuesday']);
    assert.equal(groups[3].name, 'Lions');
  });

  testApp('logins, settings and a running game are still there later', async (storage) => {
    const { admin } = await startWithAdmin(storage);
    await admin.post('createGame', { title: 'Friday' });
    await admin.post('startMatch');
    const before = await admin.state();

    const later = startApp(storage).browser({ cookie: admin.cookie });
    const now = await later.state();
    assert.equal(now.account, 'admin');
    assert.deepEqual(now.match, before.match);
  });

  testApp('late moves are made when somebody opens a page', async (storage) => {
    const { admin, browser, store } = await startWithAdmin(storage);
    await admin.post('createGame', { title: 'Friday' });
    await admin.post('startMatch');
    await store.update((db) => {
      db.match.turnEndsAt = Date.now() - 60 * 60 * 1000;
    });

    // Many pages ask at once, but the game is only played to its end once.
    const states = await Promise.all(groupIds.map(() => browser().state()));
    for (const { match } of states) assert.equal(match.phase, 'finished');
    const { days } = await browser().get('history');
    assert.equal(days.length, 1);
    assert.equal((await browser().get(`replay/${days[0].id}`)).status, 200);
  });
}
