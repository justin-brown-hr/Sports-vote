// Keeps the data in an Upstash Redis database, for hosts without files of their own, such as
// Vercel. It only needs fetch. src/store.js explains what each function does.

import { setTimeout as wait } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ONLINE_TIME, TRY_SECONDS, firstData, parseData } from './store.js';

const DATA = 'sports-vote:data';
const ONLINE = 'sports-vote:online';
const replayKey = (id) => `sports-vote:replay:${id}`;
const triesKey = (address) => `sports-vote:tries:${address}`;

const CACHE_TIME = 700; // Pages that ask at about the same time share one database request.
const MARK_PAUSE = 20_000; // Don't save who is online more often than this.

// The database runs a script in one go, so nothing can change in between.
export const scripts = {
  // Returns the version, the data unless it is the version we already have, and who was
  // online when.
  load: `
    local version = redis.call('HGET', KEYS[1], 'version') or '0'
    local data = false
    if version ~= ARGV[1] then data = redis.call('HGET', KEYS[1], 'data') end
    return { version, data, redis.call('HGETALL', KEYS[2]) }`,

  // Saves the data, and a replay if there is one. Does nothing and returns 0 if somebody
  // else has saved since the version we have.
  save: `
    if (redis.call('HGET', KEYS[1], 'version') or '0') ~= ARGV[1] then return 0 end
    redis.call('HSET', KEYS[1], 'version', ARGV[2], 'data', ARGV[3])
    if KEYS[2] then redis.call('SET', KEYS[2], ARGV[4]) end
    return 1`,
};

/** Finds the address and token that Vercel or Upstash provide, or returns null. */
export function redisSettings(env) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export function openRedisStore({ url, token, fetch = globalThis.fetch }) {
  const known = { version: '0', data: firstData(), lastSeen: {}, loadedAt: 0 };
  let loading = null;

  async function send(command, endpoint = '') {
    const response = await fetch(url + endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    const answer = await response.json();
    const error = answer.error ?? (Array.isArray(answer) && answer.find((one) => one.error)?.error);
    if (error) throw new Error(`The database answered: ${error}`);
    return answer.result ?? answer;
  }

  const run = (script, keys, values) =>
    send(['EVAL', scripts[script], keys.length, ...keys, ...values]);

  async function load() {
    const [version, data, seen] = await run('load', [DATA, ONLINE], [known.version]);
    // An answer that was overtaken by a newer one is of no use.
    if (Number(version) < Number(known.version) && version !== '0') return;
    if (version !== known.version) {
      known.version = version;
      known.data = data ? parseData(data) : firstData();
    }
    known.lastSeen = {};
    for (let i = 0; i < seen.length; i += 2) known.lastSeen[seen[i]] = Number(seen[i + 1]);
    known.loadedAt = Date.now();
  }

  return {
    async read() {
      if (Date.now() - known.loadedAt > CACHE_TIME) {
        loading ??= load().finally(() => {
          loading = null;
        });
        await loading;
      }
      return known.data;
    },

    async update(change) {
      for (let attempt = 0; attempt < 20; attempt++) {
        await load();
        const { data, version } = known;
        const next = structuredClone(data);
        const result = change(next);
        const json = JSON.stringify(next);
        if (json === JSON.stringify(data)) return result;

        const newVersion = String(Number(version) + 1);
        const keys = [DATA];
        const values = [version, newVersion, json];
        if (result?.frames) {
          keys.push(replayKey(result.id));
          values.push(gzipSync(JSON.stringify(result)).toString('base64'));
        }
        if ((await run('save', keys, values)) === 1) {
          Object.assign(known, { version: newVersion, data: next, loadedAt: Date.now() });
          return result;
        }
        // Another request was faster, so make the change again on top of the new data.
        await wait(Math.random() * 20 * (attempt + 1));
      }
      throw new Error('The database is too busy.');
    },

    async readReplay(id) {
      const packed = await send(['GET', replayKey(id)]);
      return typeof packed === 'string'
        ? gunzipSync(Buffer.from(packed, 'base64')).toString()
        : null;
    },

    async removeReplay(id) {
      await send(['DEL', replayKey(id)]);
    },

    async markOnline(account) {
      const now = Date.now();
      if (now - (known.lastSeen[account] ?? 0) < MARK_PAUSE) return;
      known.lastSeen[account] = now;
      await send(['HSET', ONLINE, account, now]);
    },

    async online() {
      const { lastSeen } = known;
      return Object.keys(lastSeen).filter((id) => Date.now() - lastSeen[id] < ONLINE_TIME);
    },

    async addTry(address) {
      const key = triesKey(address);
      const [, tries] = await send(
        [
          ['SET', key, 0, 'EX', TRY_SECONDS, 'NX'],
          ['INCR', key],
        ],
        '/pipeline',
      );
      return tries.result;
    },

    async clearTries(address) {
      await send(['DEL', triesKey(address)]);
    },
  };
}
