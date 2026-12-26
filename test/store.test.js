// The data as several servers on Vercel share it, and how often they read and save files.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createApp } from '../src/app.js';
import { createGame, firstSettings, play, startMatch as startCreated } from '../src/match.js';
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

/** Most tests need a running game, however it was created. */
function startMatch(db, random) {
  createGame(db, 'Friday');
  return startCreated(db, random);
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

test('a login through one server counts on the others at once', async () => {
  const vercel = fakeVercel();
  const [here, there] = [1, 2].map(() => createApp({ store: openStore(vercel) }));
  await there(new Request('https://sports.example/api/state')); // so it looks again later
  const login = await here(
    new Request('https://sports.example/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loginId: 'Gabriel', password: 'gabriel' }),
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
  assert.deepEqual(vercel.cache.saves, []);
  assert.equal(await firstName(store), 'Group 1');
});

test('other servers see a change within a second, and open the file only once', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const [here, there] = [openStore(vercel), openStore(vercel)];
  await there.read();
  await here.update(rename('Tigers'));
  const reads = vercel.cache.reads.length;
  pass(700);
  assert.equal(await firstName(there), 'Tigers');
  for (let i = 0; i < 3; i++) {
    pass(700);
    await there.read();
  }
  assert.equal(vercel.cache.reads.length, reads + 1);
  assert.equal(await firstName(openStore(vercel)), 'Tigers', 'and so does a new server');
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
  const keys = ['file:sports-vote.json', 'news'];
  const old = await Promise.all(keys.map((key) => vercel.cache.get(key)));
  pass(5000);
  await here.update(rename('Lions'));
  // The save of a slow server arrives last.
  for (const [i, key] of keys.entries()) await vercel.cache.set(key, old[i], { ttl: 600 });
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
  assert.deepEqual(vercel.cache.reads, [DATA]);
});

/** Asks the servers once a second, and returns how many files they read. */
async function countReads({ cache }, servers, pass, minutes) {
  const before = cache.reads.length;
  for (let second = 0; second < minutes * 60; second++) {
    pass(1000);
    await servers[second % servers.length].read();
  }
  return cache.reads.length - before;
}

test('pages that are always open rarely open the file', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  vercel.cache.pause = async () => {}; // to look a few thousand times
  const servers = [openStore(vercel), openStore(vercel)];
  await servers[0].update(rename('Tigers'));
  const perHour = await countReads(vercel, servers, pass, 60);
  assert.ok(perHour <= 7, `${perHour} reads in an hour`);

  await servers[0].update((db) => void startMatch(db, secureRandom));
  const perGame = await countReads(vercel, servers, pass, 10);
  assert.ok(perGame <= 45, `${perGame} reads in ten minutes`);

  // A game without a time limit that nobody plays gets quiet after half an hour.
  await countReads(vercel, servers, pass, 21);
  const forgotten = await countReads(vercel, servers, pass, 60);
  assert.ok(forgotten <= 7, `${forgotten} reads in an hour`);
});

test('if Vercel drops everything, a server that still knows the data puts it back', async (t) => {
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await store.update(rename('Tigers'));
  vercel.cache.entries.clear();
  pass(MINUTE);
  assert.equal(await firstName(store), 'Tigers');
  assert.equal(await firstName(openStore(vercel)), 'Tigers', 'so new servers have it too');

  vercel.cache.entries.clear();
  await store.update((db) => void db.history.push('Friday'));
  const { groups, history } = await openStore(vercel).read();
  assert.deepEqual([groups[0].name, history], ['Tigers', ['Friday']]);
});

test('if nobody knows the data anymore, the admin can still log in', async () => {
  const vercel = fakeVercel();
  await openStore(vercel).update((db) => {
    rename('Tigers')(db);
    db.admin.passwordHash = 'changed';
  });
  vercel.cache.entries.clear();
  const store = openStore(vercel);
  assert.equal(await firstName(store), 'Group 1');
  const login = await createApp({ store })(
    new Request('https://sports.example/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loginId: 'Gabriel', password: 'gabriel' }),
    }),
  );
  assert.equal(login.status, 200);
});

test('during an outage, pages show the last data, and a new server does not look new', async (t) => {
  t.mock.method(console, 'error', () => {});
  const pass = stopClock(t);
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await store.update(rename('Tigers'));

  vercel.cache.isBroken = true;
  pass(MINUTE);
  assert.equal(await firstName(store), 'Tigers');
  const late = openStore(vercel);
  await assert.rejects(late.read(), /not available/);
  await assert.rejects(late.update(rename('Lions')), /not available/);

  vercel.cache.isBroken = false;
  pass(3000);
  assert.equal(await firstName(late), 'Tigers');
});

test('many pages that notice a late group cause one save', async () => {
  const { cache, files } = fakeVercel();
  const store = openStore({ files });
  await store.update((db) => {
    db.next.settings.game = 'packs'; // Another game could end, which also saves a replay.
    startMatch(db, secureRandom);
    db.match.turnEndsAt = Date.now() - 2000;
  });
  cache.saves.length = 0;
  const answer = createApp({ store });
  const ask = () => answer(new Request('https://sports.example/api/state'));
  await Promise.all(Array.from({ length: 20 }, ask));
  assert.deepEqual(cache.saves, [DATA]);
  });

test('strangers cannot make the app save anything', async () => {
  const { cache, files } = fakeVercel();
  const answer = createApp({ store: openStore({ files, cache }) });
  for (const action of ['login', 'logout', 'setup', 'startMatch', 'play']) {
    await answer(
      new Request(`https://sports.example/api/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"loginId":"Gabriel","password":"let me in"}',
      }),
    );
  }
  assert.deepEqual(cache.saves, []);
});

test('a server reads a replay only once', async () => {
  const vercel = fakeVercel();
  const store = openStore(vercel);
  await vercel.files.write('replays/friday.json', '{"frames":[]}');
  for (let i = 0; i < 3; i++) {
    assert.equal(await store.readReplay('friday'), '{"frames":[]}');
    assert.equal(await store.readReplay('nothing'), null);
  }
  assert.deepEqual(vercel.cache.reads, ['replays/friday.json', 'replays/nothing.json']);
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

test('data from an older version of the app keeps its title, but not its other settings', async () => {
  const vercel = fakeVercel();
  const { savedAt, ...old } = structuredClone(await openStore(vercel).read());
  old.next.settings = { title: 'Friday', date: '2027-01-05', game: 'packs', turnSeconds: 0 };
  old.admin = { loginId: 'admin', passwordHash: null };
  old.groups[0].name = 'Tigers';
  await vercel.files.write(DATA, JSON.stringify(old));
  const store = openStore({ files: vercel.files });
  const { settings } = (await store.read()).next;
  assert.deepEqual(settings, { ...firstSettings, title: 'Friday' });
  assert.equal((await store.read()).admin.loginId, 'Gabriel');
  await store.update(rename('Lions'));
  assert.equal(await firstName(store), 'Lions');
});
