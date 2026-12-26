// Stands in for Vercel's Runtime Cache, which all servers share. Answers take a random moment, so
// that requests overtake each other like on a real network.

import { setTimeout as wait } from 'node:timers/promises';
import { openCacheFiles } from '../src/cache-files.js';

const FILE = 'file:';

export function fakeCache() {
  const entries = new Map();
  const cache = {
    entries,
    reads: [], // the names of all files that were read
    saves: [],
    isBroken: false,
    pause: () => wait(Math.random() * 3),

    async get(key) {
      if (key.startsWith(FILE)) cache.reads.push(key.slice(FILE.length));
      await cache.pause();
      if (cache.isBroken) throw new Error('The cache is not available.');
      const entry = entries.get(key);
      return entry && entry.until > Date.now() ? JSON.parse(entry.json) : null;
    },
    async set(key, value, { ttl }) {
      if (key.startsWith(FILE)) cache.saves.push(key.slice(FILE.length));
      const entry = { json: JSON.stringify(value), until: Date.now() + ttl * 1000 };
      await cache.pause();
      if (cache.isBroken) throw new Error('The cache is not available.');
      entries.set(key, entry);
    },
    async delete(key) {
      await cache.pause();
      entries.delete(key);
    },
  };
  return cache;
}

/** What every server on Vercel gets. */
export function fakeVercel() {
  const cache = fakeCache();
  return { cache, files: openCacheFiles(cache) };
}
