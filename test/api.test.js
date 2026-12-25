// The whole API, once with the data in files (on a PC) and once in Redis (on Vercel).

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createApp } from '../src/app.js';
import { openRedisStore } from '../src/redis-store.js';
import { openFileStore } from '../src/store.js';
import { fakeRedis, groupIds, seededRandom, sixCards } from './support.js';

const folder = mkdtempSync(path.join(tmpdir(), 'sports-vote-'));
after(() => rmSync(folder, { recursive: true }));

const coach = { loginId: 'coach', password: 'correct horse' };
const setupCode = 'let me in, please';

/** Each kind of storage makes a function that opens the same data, also a second time. */
const storages = {
  'data in files'() {
    const file = path.join(mkdtempSync(path.join(folder, 'app-')), 'data.json');
    return () => openFileStore(file);
  },
  'data in Redis'() {
    const redis = fakeRedis();
    return () => openRedisStore(redis);
  },
};

function startApp(openStore, options) {
  const store = openStore();
  const answer = createApp({ store, random: seededRandom(5), setupCode, ...options });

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

async function startWithAdmin(openStore) {
  const app = startApp(openStore);
  const admin = app.browser();
  assert.equal((await admin.post('setup', { ...coach, code: setupCode })).status, 200);
  return { ...app, admin };
}

async function logInLead({ admin, browser }, group) {
  const password = `password of ${group}`;
  await admin.post('setGroupPassword', { group, password });
  const lead = browser();
  const { loginId } = (await admin.state()).groups.find(({ id }) => id === group);
  assert.equal((await lead.post('login', { loginId, password })).status, 200);
  return lead;
}

for (const [storage, prepare] of Object.entries(storages)) {
  const testApp = (name, run) => test(`${name} (${storage})`, () => run(prepare()));

  testApp('only somebody with the setup code can create the admin account', async (openStore) => {
    const { browser } = startApp(openStore);
    const admin = browser();
    for (const code of ['a wrong guess', undefined, null, 5]) {
      assert.equal((await admin.post('setup', { ...coach, code })).status, 403);
    }
    assert.equal((await admin.post('setup', { ...coach, code: setupCode })).status, 200);
    assert.equal((await admin.state()).account, 'admin');
  });

  testApp('the setup code also sets a new admin password if it was lost', async (openStore) => {
    const { admin, browser } = await startWithAdmin(openStore);
    const password = 'battery staple';
    const answer = await browser().post('setup', { ...coach, password, code: setupCode });
    assert.equal(answer.status, 200);
    assert.equal((await admin.state()).account, null, 'the old login stops working');
    assert.equal((await browser().post('login', coach)).status, 401);
    assert.equal((await browser().post('login', { ...coach, password })).status, 200);
  });

  testApp('without a good setup code on the server, nobody can become admin', async (openStore) => {
    for (const code of [undefined, '', 'too short']) {
      const { browser } = startApp(openStore, { setupCode: code });
      assert.equal((await browser().post('setup', { ...coach, code })).status, 403);
    }
  });

  testApp('a lead logs in with the login ID and password the admin chose', async (openStore) => {
    const { admin, browser } = await startWithAdmin(openStore);
    await admin.post('changeGroup', { group: 'g2', name: 'Tigers', loginId: 'tina' });
    await admin.post('setGroupPassword', { group: 'g2', password: 'volley-2026' });

    const lead = browser();
    const password = 'volley-2026';
    assert.equal((await lead.post('login', { loginId: 'tina', password: 'volley' })).status, 401);
    assert.equal((await lead.post('login', { loginId: 'Tina', password })).status, 200);
    const state = await lead.state();
    assert.equal(state.account, 'g2');
    assert.equal(state.groups[1].name, 'Tigers');

    await lead.post('logout');
    assert.equal((await lead.state()).account, null);
  });

  testApp('a lead without a password cannot log in', async (openStore) => {
    const { browser } = await startWithAdmin(openStore);
    for (const password of ['', null, undefined]) {
      assert.equal((await browser().post('login', { loginId: 'group3', password })).status, 401);
    }
  });

  testApp('password guessing is stopped after five tries from one address', async (openStore) => {
    const { browser } = await startWithAdmin(openStore);
    const guess = (password) => browser().post('login', { ...coach, password });
    const answers = await Promise.all(['a', 'b', 'c', 'd', 'e'].map(guess));
    assert.ok(answers.every(({ status }) => status === 401));
    assert.match((await guess(coach.password)).error, /Too many tries/);
    const elsewhere = browser({ address: '203.0.113.6' });
    assert.equal((await elsewhere.post('login', coach)).status, 200);
  });

  testApp('on an HTTPS page, the login cookie is only sent over HTTPS', async (openStore) => {
    const { browser } = await startWithAdmin(openStore);
    const secure = await browser().post('login', coach, { Origin: 'https://sports.example' });
    assert.match(secure.newCookie, /; Secure;/);
    const plain = await browser().post('login', coach, { Origin: 'http://localhost:3000' });
    assert.doesNotMatch(plain.newCookie, /Secure/);
  });

  testApp('two accounts cannot share a login ID', async (openStore) => {
    const { admin } = await startWithAdmin(openStore);
    for (const loginId of ['group1', 'GROUP1', 'coach']) {
      const answer = await admin.post('changeGroup', { group: 'g2', loginId });
      assert.match(answer.error, /already in use/);
    }
  });

  testApp('only the admin uses the admin actions, and only leads play', async (openStore) => {
    const app = await startWithAdmin(openStore);
    const lead = await logInLead(app, 'g1');
    const adminActions = [
      'changeSettings',
      'changeGroup',
      'setGroupPassword',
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

  testApp('login IDs and the next settings are only shown to the admin', async (openStore) => {
    const app = await startWithAdmin(openStore);
    const lead = await logInLead(app, 'g1');
    const adminState = await app.admin.state();
    assert.equal(adminState.groups[0].loginId, 'group1');
    assert.equal(adminState.next.title, 'Match day');
    for (const state of [await lead.state(), await app.browser().state()]) {
      assert.equal(state.next, undefined);
      assert.doesNotMatch(JSON.stringify(state), /loginId|adminLoginId|passwordHash|sessions/);
    }
  });

  testApp('a page only gets the state when something changed', async (openStore) => {
    const { admin, browser } = await startWithAdmin(openStore);
    const { tag } = await browser().state();
    assert.equal((await browser().get(`state?have=${tag}`)).status, 204);
    await admin.post('changeSettings', { title: 'Friday' });
    const news = await browser().get(`state?have=${tag}`);
    assert.equal(news.status, 200);
    assert.equal(news.match.title, 'Friday');
  });

  testApp('the admin sees which leads have a page open', async (openStore) => {
    const app = await startWithAdmin(openStore);
    const lead = await logInLead(app, 'g3');
    await lead.state();
    const { groups } = await app.admin.state();
    const online = groups.filter((group) => group.online).map(({ id }) => id);
    assert.deepEqual(online, ['g3']);
  });

  testApp('a lead can only play for their own group', async (openStore) => {
    const app = await startWithAdmin(openStore);
    const leads = { g1: await logInLead(app, 'g1'), g2: await logInLead(app, 'g2') };
    await app.admin.post('startMatch');
    const [active] = (await app.admin.state()).match.active;
    const waiting = active === 'g1' ? 'g2' : 'g1';
    const move = { type: 'open', pack: 0 };
    const answer = await leads[waiting].post('play', { group: active, move });
    assert.match(answer.error, /isn't your turn/);
    assert.deepEqual((await app.admin.state()).match.active, [active]);
  });

  testApp('six leads play a match day, which is stored with a replay', async (openStore) => {
    const app = await startWithAdmin(openStore);
    const leads = {};
    for (const id of groupIds) leads[id] = await logInLead(app, id);
    await app.admin.post('changeSettings', { title: 'Tuesday', date: '2026-12-29' });
    await app.admin.post('startMatch');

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
    assert.deepEqual([days[0].title, days[0].date], ['Tuesday', '2026-12-29']);
    assert.deepEqual(days[0].cards, match.tickets);

    const replay = await spectator.get(`replay/${days[0].id}`);
    assert.equal(replay.frames.length, match.log.length + 2);
    assert.deepEqual(replay.frames.at(-1).tickets, match.tickets);

    await app.admin.post('removeResult', { id: days[0].id });
    assert.deepEqual((await spectator.get('history')).days, []);
    assert.equal((await spectator.get(`replay/${days[0].id}`)).status, 404);
    assert.equal(await app.store.readReplay(days[0].id), null);
  });

  testApp('only replays from the history can be opened', async (openStore) => {
    const { browser } = await startWithAdmin(openStore);
    for (const id of ['', 'nothing', '..%2Fdata', '%00']) {
      assert.equal((await browser().get(`replay/${id}`)).status, 404, id);
    }
  });

  testApp('a new password logs the lead out', async (openStore) => {
    const app = await startWithAdmin(openStore);
    const lead = await logInLead(app, 'g5');
    assert.equal((await lead.state()).account, 'g5');
    await app.admin.post('setGroupPassword', { group: 'g5', password: 'something else' });
    assert.equal((await lead.state()).account, null);
  });

  testApp('the admin needs the current password to change it', async (openStore) => {
    const { admin, browser } = await startWithAdmin(openStore);
    const otherPc = browser();
    await otherPc.post('login', coach);
    assert.equal((await otherPc.state()).account, 'admin');

    const password = 'battery staple';
    const wrong = await admin.post('changeAdminPassword', { current: 'nope', password });
    assert.match(wrong.error, /current password/);
    await admin.post('changeAdminPassword', { current: coach.password, password });
    assert.equal((await admin.state()).account, 'admin');
    assert.equal((await otherPc.state()).account, null);
    assert.equal((await otherPc.post('login', { ...coach, password })).status, 200);
  });

  testApp('the admin can change settings and groups during a game', async (openStore) => {
    const { admin } = await startWithAdmin(openStore);
    await admin.post('startMatch');
    assert.equal((await admin.post('changeSettings', { title: 'Friday' })).status, 200);
    assert.equal((await admin.post('changeGroup', { group: 'g4', name: 'Lions' })).status, 200);
    const { groups, match, next } = await admin.state();
    assert.deepEqual([match.phase, match.title, next.title], ['playing', 'Match day', 'Friday']);
    assert.equal(groups[3].name, 'Lions');
  });

  testApp('logins, settings and a running game are still there later', async (openStore) => {
    const { admin } = await startWithAdmin(openStore);
    await admin.post('changeSettings', { title: 'Friday' });
    await admin.post('startMatch');
    const before = await admin.state();

    const later = startApp(openStore).browser({ cookie: admin.cookie });
    const now = await later.state();
    assert.equal(now.account, 'admin');
    assert.deepEqual(now.match, before.match);
  });

  testApp('late moves are made when somebody opens a page', async (openStore) => {
    const { admin, browser, store } = await startWithAdmin(openStore);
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
