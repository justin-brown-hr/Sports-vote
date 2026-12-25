import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startMatch, play } from '../src/match.js';
import { openRedisStore, redisSettings } from '../src/redis-store.js';
import { RuleError, secureRandom } from '../src/rules.js';
import { fakeRedis, groupIds } from './support.js';

test('changes that several servers make at the same time are all kept', async () => {
  const redis = fakeRedis();
  const servers = [openRedisStore(redis), openRedisStore(redis), openRedisStore(redis)];
  const numbers = Array.from({ length: 30 }, (_, number) => number);
  await Promise.all(
    numbers.map((number) => servers[number % 3].update((db) => void db.history.push(number))),
  );
  const { history } = await openRedisStore(redis).read();
  assert.deepEqual(history.toSorted((a, b) => a - b), numbers);
});

test('six groups can bid at the same moment through different servers', async () => {
  const redis = fakeRedis();
  const servers = [openRedisStore(redis), openRedisStore(redis)];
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
  const { history, match } = await openRedisStore(redis).read();
  assert.equal(match.phase, 'finished');
  assert.equal(history.length, 1);
  const replay = JSON.parse(await servers[0].readReplay(history[0].id));
  assert.equal(replay.frames.length, 8);
});

test('a move is checked against the newest data, not against an older copy', async () => {
  const redis = fakeRedis();
  const [here, there] = [openRedisStore(redis), openRedisStore(redis)];
  await here.read();
  await there.update((db) => {
    db.groups[0].name = 'Tigers';
  });
  await here.update((db) => assert.equal(db.groups[0].name, 'Tigers'));
});

test('a refused change saves nothing', async () => {
  const redis = fakeRedis();
  const store = openRedisStore(redis);
  const refused = store.update((db) => {
    db.groups[0].name = 'Tigers';
    throw new RuleError('No.');
  });
  await assert.rejects(refused, RuleError);
  assert.equal((await openRedisStore(redis).read()).groups[0].name, 'Group 1');
});

test('pages that ask at the same time share one database request', async () => {
  const redis = fakeRedis();
  const store = openRedisStore(redis);
  await Promise.all(Array.from({ length: 20 }, () => store.read()));
  await store.read();
  assert.equal(redis.requests.length, 1);
});

test('an unchanged state is not loaded a second time', async () => {
  const redis = fakeRedis();
  const store = openRedisStore(redis);
  await store.update((db) => void db.history.push('day'));
  await store.update(() => {});
  const [, , , , , knownVersion] = redis.requests.at(-1);
  assert.equal(knownVersion, '1');
});

test('a database problem is reported', async () => {
  const store = openRedisStore({ ...fakeRedis(), token: 'wrong' });
  await assert.rejects(store.read(), /WRONGPASS/);
  await assert.rejects(store.addTry('203.0.113.5'), /WRONGPASS/);
});

test('the database settings can come from Vercel or from Upstash', () => {
  const settings = { url: 'https://example.upstash.io', token: 'token' };
  const { url, token } = settings;
  assert.deepEqual(redisSettings({ KV_REST_API_URL: url, KV_REST_API_TOKEN: token }), settings);
  const upstash = { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token };
  assert.deepEqual(redisSettings(upstash), settings);
  assert.equal(redisSettings({ KV_REST_API_URL: url }), null);
});
