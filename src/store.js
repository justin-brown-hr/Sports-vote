// Keeps the data in files, for running the app on a PC: everything in one JSON file, and each
// replay in a file of its own. src/redis-store.js does the same in an online database.
//
// Both stores have these functions:
//   read()               returns the newest data, which must not be changed directly
//   update(change)       changes a copy of the data and saves it. If the change throws, nothing
//                        happens. If it returns a replay, the replay is stored as well. It can
//                        run more than once if another request was faster.
//   readReplay(id)       returns the replay as JSON text, or null if there is none
//   removeReplay(id)
//   markOnline(account)  remembers that this account has a page open
//   online()             returns the accounts that have a page open
//   addTry(address)      counts a login try and returns how many there were in 30 seconds
//   clearTries(address)

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { firstSettings, newDay } from './match.js';

export const ONLINE_TIME = 75_000; // Quiet pages only ask for news once a minute.
export const TRY_SECONDS = 30;

const bibColors = ['#e5383b', '#2563eb', '#facc15', '#7c3aed', '#1f2937', '#f8fafc'];

export function firstData() {
  return {
    admin: { loginId: 'admin', passwordHash: null },
    groups: bibColors.map((color, index) => ({
      id: `g${index + 1}`,
      name: `Group ${index + 1}`,
      color,
      loginId: `group${index + 1}`,
      passwordHash: null, // The lead can log in once the admin sets a password.
    })),
    next: newDay(), // the match day that the admin is preparing
    match: null, // the running or latest game
    history: [],
    sessions: {}, // hashed session token -> { account, expiresAt }
  };
}

/** Reads saved data. An older version of the app may not have saved the newest settings. */
export function parseData(json) {
  const data = JSON.parse(json);
  data.next.settings = { ...firstSettings, ...data.next.settings };
  return data;
}

export function openFileStore(file) {
  const replayFile = (id) => path.join(path.dirname(file), 'replays', `${id}.json.gz`);
  const lastSeen = new Map(); // account -> time
  const tries = new Map(); // address -> { count, until }
  let data = existsSync(file) ? parseData(readFileSync(file, 'utf8')) : firstData();

  return {
    async read() {
      return data;
    },

    async update(change) {
      const next = structuredClone(data);
      const result = change(next);
      // The replay goes first. If the app stops in between, the last move can be made again.
      if (result?.frames) writeWhole(replayFile(result.id), gzipSync(JSON.stringify(result)));
      writeWhole(file, JSON.stringify(next, null, 2));
      data = next;
      return result;
    },

    async readReplay(id) {
      return existsSync(replayFile(id)) ? gunzipSync(readFileSync(replayFile(id))).toString() : null;
    },

    async removeReplay(id) {
      rmSync(replayFile(id), { force: true });
    },

    async markOnline(account) {
      lastSeen.set(account, Date.now());
    },

    async online() {
      return [...lastSeen.keys()].filter((id) => Date.now() - lastSeen.get(id) < ONLINE_TIME);
    },

    async addTry(address) {
      const now = Date.now();
      for (const [old, { until }] of tries) if (until <= now) tries.delete(old);
      const { count, until } = tries.get(address) ?? { count: 0, until: now + TRY_SECONDS * 1000 };
      tries.set(address, { count: count + 1, until });
      return count + 1;
    },

    async clearTries(address) {
      tries.delete(address);
    },
  };
}

/** Writes a second file and then renames it, so a crash can't leave half a file. */
function writeWhole(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  const draft = `${file}.new`;
  writeFileSync(draft, content, { mode: 0o600 });
  renameSync(draft, file);
}
