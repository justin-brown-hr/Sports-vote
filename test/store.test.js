// The data as several servers on Vercel share it, and how often they read and save files. Vercel's
// free plan allows 10,000 reads and 2,000 saves a month.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { hashPassword } from '../src/accounts.js';
import { createApp } from '../src/app.js';
import { play, startMatch } from '../src/match.js';
import { RuleError, secureRandom } from '../src/rules.js';
import { openStore } from '../src/store.js';
import { fakeVercel } from './fake-vercel.js';
import { groupIds } from './support.js';

const MINUTE = 60_000;
const DATA = 'sports-vote.json';

/** Lets a test decide what time it is. */
function stopClock(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  return (ms) => t.mock.timers.tick(ms);
}

const rename = (name) => (db) => {
  db.groups[0].name = name;
};
const firstName = async (server) => (await server.read()).groups[0].name;

test('changes that several servers make at the same time are all kept', async () => {
  const vercel = fakeVercel();
  const servers = [openStore(vercel), openStore(vercel), openStore(vercel)];
  const numbers = Array.from({ length: 30 }, (_, number) => number);
  await Promise.all(
    numbers.map((number) => servers[number % 3].update((db) => void db.history.push(number))),
  );
  const { history } = await openStore(vercel).read();
  assert.deepEqual(history.toSorted((a, b) => a - b), numbers);
});

test('six groups can bid at the same moment through different servers', async () => {
  const vercel = fakeVercel();
  const servers = [openStore(vercel), openStore(vercel)];
  await servers[0].update((db) => {
    db.next.settings.game = 'deadline';
    startMatch(db, secureRandom);
  });
  const answers = await Promise.all(
    groupIds.map((id, index) =>
      servers[index % 2].update((db) =>
        play(db, id, { type: 'bid', card: 'volleyball', coins: index }, secureRandom),
      ),
    ),
  );
  assert.equal(answers.filter((replay) => replay?.frames).length, 1, 'one bid ended the game');
  const { history, match } = await openStore(vercel).read();
  assert.equal(match.phase, 'finished');
  assert.equal(history.length, 1);
  const replay = JSON.parse(await servers[0].readReplay(history[0].replayId));
  assert.equal(replay.frames.length, 8);
});

test('if two servers end a game at the same time, the replay shows the result that counts', async () => {
  const vercel = fakeVercel();
  const servers = Array.from({ length: 4 }, () => openStore(vercel));
  await servers[0].update((db) => {
    db.next.settings.game = 'deadline';
    startMatch(db, secureRandom);
    db.match.turnEndsAt = Date.now() - MINUTE;
  });
  // Every server deals the cards of the late groups at random.
  const apps = servers.map((store) => createApp({ store }));
  await Promise.all(apps.map((answer) => answer(new Request('https://sports.example/api/state'))));

  const { history } = await openStore(vercel).read();
  assert.equal(history.length, 1);
  const replay = JSON.parse(await servers[0].readReplay(history[0].replayId));
  assert.deepEqual(replay.frames.at(-1).tickets, history[0].cards);
});

test('of two people who create the admin account through different servers, one gets it', async () => {
  const vercel = fakeVercel();
  const setUp = (loginId) =>
    createApp({ store: openStore(vercel) })(
      new Request('https://sports.example/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginId, password: 'correct horse' }),
      }),
    );
  const answers = await Promise.all([setUp('coach'), setUp('trainer')]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 403]);
  const winner = answers[0].status === 200 ? 'coach' : 'trainer';
  assert.equal((await openStore(vercel).read()).admin.loginId, winner);
});

test('a login through one server counts on the others at once', async () => {
  const vercel = fakeVercel();
  const [here, there] = [1, 2].map(() => createApp({ store: openStore(vercel) }));
  await there(new Request('https://sports.example/api/state')); // so it looks again later
  const login = await here(
    new Request('https://sports.example/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loginId: 'coach', password: 'correct horse' }),
    }),
  );
  const headers = { cookie: login.headers.getSetCookie()[0].split(';')[0] };
  const answer = await there(new Request('https://sports.example/api/state', { headers }));
  assert.equal((await answer.json()).account, 'admin');
});

test('a move is checked against the newest data, not against an older copy', async () => {
  const vercel = fakeVercel();
  const [here, there] = [openStore(vercel), openStore(vercel)];
  await here.read();
  await there.update(rename('Tigers'));
  await here.update((db) => assert.equal(db.groups[0].name, 'Tigers'));
});

test('a refused change saves nothing', async () => {
  const vercel = fakeVercel();
  const store = openStore(vercel);
  const refused = store.update((db) => {
    rename('Tigers')(db);
    throw new RuleError('No.');
  });
  await assert.rejects(refused, RuleError);
  await store.update(() => {});
  assert.deepEqual(vercel.blob.saves, []);
  assert.equal(await firstName(store), 'Group 1');
});

test('if the answer to a save gets lost, the change is not made twice', async () => {
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await store.update((db) => void db.history.push('Tuesday'));
  vercel.blob.answerGetsLost = true;
  await store.update((db) => void db.history.push('Friday'));
  assert.deepEqual((await openStore(vercel).read()).history, ['Tuesday', 'Friday']);
});

test('other servers see a change within a second, without opening the file', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const [here, there] = [openStore(vercel), openStore(vercel)];
  await there.read();
  await here.update(rename('Tigers'));
  const reads = vercel.blob.reads.length;
  pass(700);
  assert.equal(await firstName(there), 'Tigers');
  assert.equal(await firstName(openStore(vercel)), 'Tigers', 'and so does a new server');
  assert.equal(vercel.blob.reads.length, reads);
});

test('if a server stops before it tells the others, they still find its change', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const there = openStore(vercel);
  await there.update((db) => void startMatch(db, secureRandom));
  await openStore({ files: vercel.files }).update(rename('Tigers'));
  pass(15_000);
  assert.equal(await firstName(there), 'Tigers');
});

test('a server never goes back to older data', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const [here, there] = [openStore(vercel), openStore(vercel)];
  await there.update(rename('Tigers'));
  const old = { data: await vercel.cache.get('data'), news: await vercel.cache.get('news') };
  pass(5000);
  await here.update(rename('Lions'));
  // A slow server shares its older copy last.
  for (const key of ['data', 'news']) await vercel.cache.set(key, old[key], { ttl: 600 });
  pass(700);
  assert.equal(await firstName(here), 'Lions');
  pass(700);
  assert.equal(await firstName(there), 'Lions', 'and it repairs the shared copy');
});

test('a slow answer does not bring back older data', async (t) => {
  const pass = stopClock(t);
  const { files } = fakeVercel();
  let delay = null; // for the next file that is read
  const store = openStore({
    files: {
      ...files,
      async read(name) {
        const myDelay = delay;
        delay = null;
        const file = await files.read(name);
        await myDelay;
        return file;
      },
    },
  });
  await store.update(rename('Tigers'));

  pass(MINUTE);
  const { promise, resolve: stopWaiting } = Promise.withResolvers();
  delay = promise;
  const slowRead = store.read();
  while (delay) await wait(1);
  await store.update(rename('Lions'));
  stopWaiting();
  await slowRead;
  assert.equal(await firstName(store), 'Lions');
});

test('pages that ask at the same time cause one file read', async () => {
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await Promise.all(Array.from({ length: 20 }, () => store.read()));
  await store.read();
  assert.deepEqual(vercel.blob.reads, [DATA]);
});

/** Asks both servers once a second, and returns how many files they read. */
async function countReads({ blob }, servers, pass, minutes) {
  const before = blob.reads.length;
  for (let second = 0; second < minutes * 60; second++) {
    pass(1000);
    await servers[second % servers.length].read();
  }
  return blob.reads.length - before;
}

test('pages that are always open stay far below the monthly limit', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  vercel.cache = instantCache();
  const servers = [openStore(vercel), openStore(vercel)];
  await servers[0].update(rename('Tigers'));
  const perHour = await countReads(vercel, servers, pass, 60);
  assert.ok(perHour <= 7, `${perHour} reads in an hour`); // 5,000 a month

  await servers[0].update((db) => void startMatch(db, secureRandom));
  const perGame = await countReads(vercel, servers, pass, 10);
  assert.ok(perGame <= 45, `${perGame} reads in ten minutes`);

  // A game without a time limit that nobody plays gets quiet after half an hour.
  await countReads(vercel, servers, pass, 21);
  const forgotten = await countReads(vercel, servers, pass, 60);
  assert.ok(forgotten <= 7, `${forgotten} reads in an hour`);
});

/** Without the random moments of fakeCache, a test can look a few thousand times. */
function instantCache() {
  const entries = new Map();
  return {
    get: async (key) => (entries.get(key)?.until > Date.now() ? entries.get(key).value : null),
    set: async (key, value, { ttl }) =>
      void entries.set(key, { value: structuredClone(value), until: Date.now() + ttl * 1000 }),
  };
}

test('without the cache, everything still works', async (t) => {
  t.mock.method(console, 'error', () => {});
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const broken = async () => {
    throw new Error('The cache is not available.');
  };
  vercel.cache = { get: broken, set: broken };
  const [here, there] = [openStore(vercel), openStore(vercel)];
  await there.read();
  await here.update(rename('Tigers'));
  assert.equal(await firstName(here), 'Tigers');
  pass(MINUTE);
  assert.equal(await firstName(there), 'Tigers');
  const perHour = await countReads(vercel, [there], pass, 60);
  assert.ok(perHour <= 61, `${perHour} reads in an hour`);
});

test('a storage problem is reported, and the app does not look new', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const pass = stopClock(t);
  const vercel = fakeVercel();
  await openStore(vercel).update(rename('Tigers'));
  const { token } = vercel.blob;
  vercel.blob.token = 'changed';
  const store = openStore({ files: vercel.files });
  const problem = { status: 503, message: /can't use its storage/ };
  await assert.rejects(store.read(), problem);
  for (let i = 0; i < 2; i++) {
    pass(1000);
    await assert.rejects(store.read(), problem);
  }
  assert.equal(vercel.blob.reads.length, 2, 'a broken storage is not asked every second');
  assert.match(log.mock.calls[0].arguments[0].cause.message, /403/);
  await assert.rejects(store.update(rename('Lions')), problem);

  vercel.blob.token = token;
  pass(3000);
  assert.equal(await firstName(store), 'Tigers');
});

test('during an outage, pages still show the last data', async (t) => {
  t.mock.method(console, 'error', () => {});
  const pass = stopClock(t);
  const { blob, files } = fakeVercel();
  const store = openStore({ files });
  await store.update(rename('Tigers'));
  blob.token = 'changed';
  pass(MINUTE);
  assert.equal(await firstName(store), 'Tigers');
});

test('if somebody deletes the data file, the app starts again from zero', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await store.update(rename('Tigers'));
  await vercel.files.remove(DATA);
  pass(10 * MINUTE);
  assert.equal(await firstName(store), 'Group 1');
  await store.update(rename('Lions'));
  pass(3000);
  assert.equal(await firstName(openStore(vercel)), 'Lions');
});

test('many pages that notice a late group cause one save', async () => {
  const { blob, files } = fakeVercel();
  const store = openStore({ files });
  await store.update((db) => {
    startMatch(db, secureRandom);
    db.match.turnEndsAt = Date.now() - 2000;
  });
  blob.saves.length = 0;
  const answer = createApp({ store });
  const ask = () => answer(new Request('https://sports.example/api/state'));
  await Promise.all(Array.from({ length: 20 }, ask));
  assert.deepEqual(blob.saves, [DATA]);
  assert.equal(blob.reads.length, 2, 'one for the start of the game and one for the late group');
});

test('strangers cannot use up the monthly limits', async (t) => {
  const pass = stopClock(t);
  const { blob, cache, files } = fakeVercel();
  const hash = await hashPassword('correct horse');
  await files.write('admin-lock.json', '{}');
  await openStore({ files, cache }).update((db) => {
    db.admin.passwordHash = hash;
    db.next.settings.game = 'deadline';
    startMatch(db, secureRandom);
    db.match.turnEndsAt = Date.now() - MINUTE;
  });
  const answer = createApp({ store: openStore({ files, cache }) });
  await answer(new Request('https://sports.example/api/state')); // ends the game
  const { history } = await openStore({ files, cache }).read();
  blob.reads.length = 0;
  blob.saves.length = 0;

  const post = { method: 'POST', body: '{"loginId":"admin","password":"let me in"}' };
  const requests = {
    state: {},
    history: {},
    [`replay/${history[0].id}`]: {},
    'replay/nothing': {},
    login: post,
    logout: post,
    setup: post,
    startMatch: post,
  };
  for (let round = 0; round < 10; round++) {
    pass(1000);
    for (const [place, options] of Object.entries(requests)) {
      const headers = { 'Content-Type': 'application/json', 'X-Forwarded-For': `stranger ${round}` };
      await answer(new Request(`https://sports.example/api/${place}`, { ...options, headers }));
    }
  }
  assert.deepEqual(blob.saves, []);
  assert.deepEqual(blob.reads.sort(), ['admin-lock.json', `replays/${history[0].replayId}.json`]);
});

test('a server reads a replay only once', async () => {
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await vercel.files.write('replays/friday.json', '{"frames":[]}');
  for (let i = 0; i < 3; i++) {
    assert.equal(await store.readReplay('friday'), '{"frames":[]}');
    assert.equal(await store.readReplay('nothing'), null);
  }
  assert.deepEqual(vercel.blob.reads, ['replays/friday.json', 'replays/nothing.json']);
});

test('servers agree on who is online', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const servers = [openStore(vercel), openStore(vercel)];
  const askEveryServer = async () => {
    for (const server of servers) await server.read();
  };
  await askEveryServer();
  servers[0].markOnline('g3');
  servers[1].markOnline('admin');
  for (let look = 0; look < 2; look++) {
    pass(700);
    await askEveryServer();
  }
  for (const server of servers) assert.deepEqual(server.online().sort(), ['admin', 'g3']);

  // The lead's page now only reaches one server, which must be enough for both.
  for (let second = 0; second < 120; second += 5) {
    pass(5000);
    servers[0].markOnline('g3');
    await askEveryServer();
    assert.ok(servers[1].online().includes('g3'), `after ${second} seconds`);
  }
  assert.deepEqual(servers[1].online(), ['g3']);
});

test('data from an older version of the app gets the newest settings', async () => {
  const vercel = fakeVercel();
  const { savedAt, ...old } = structuredClone(await openStore(vercel).read());
  delete old.next.settings.coinsPerMonth;
  old.groups[0].name = 'Tigers';
  await vercel.files.write(DATA, JSON.stringify(old));
  const store = openStore({ files: vercel.files });
  assert.equal((await store.read()).next.settings.coinsPerMonth, 100);
  await store.update(rename('Lions'));
  assert.equal(await firstName(store), 'Lions');
});
