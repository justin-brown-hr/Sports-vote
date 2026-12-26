// Keeps the app's files in Vercel's Runtime Cache, which every project has without any setup.
// src/store.js explains what each function does.
//
// Vercel may drop files that nobody used for a while. The cache also can't compare and save in one
// step, so a save checks before and after whether another server was faster.

import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

const KEEP_SECONDS = 365 * 24 * 60 * 60;
const SETTLE_TIME = 50; // milliseconds in which another server's save can still arrive
const TAGS_KEPT = 50;

export function openCacheFiles(cache) {
  const save = (name, file) => cache.set(`file:${name}`, file, { ttl: KEEP_SECONDS });
  const load = (name) => cache.get(`file:${name}`);

  return {
    async read(name) {
      const file = await load(name);
      return file ? { text: file.text, tag: file.tags[0] } : null;
    },

    async write(name, text, tag) {
      if (tag === undefined) {
        await save(name, { text, tags: [randomUUID()] });
        return true;
      }
      const before = await load(name);
      if (before && before.tags[0] !== tag) return false;

      const newTag = randomUUID();
      const tags = [newTag, ...(before?.tags ?? [])].slice(0, TAGS_KEPT);
      await save(name, { text, tags });
      await wait(SETTLE_TIME);
      // Other servers may already have built on this version. Then its tag is still in the list.
      const after = await load(name);
      return !after || after.tags.includes(newTag);
    },

    remove: (name) => cache.delete(`file:${name}`),
  };
}
