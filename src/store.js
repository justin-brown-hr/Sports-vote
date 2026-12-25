// Keeps everything the app knows in a few JSON files:
//
//   sports-vote.json  logins, settings, the running game and the history
//   replays/….json    one replay for each match day
//   admin-lock.json   while it exists, nobody can create a new admin account
//
// On Vercel they are in Vercel Blob (src/blob-files.js), on a PC in a folder (src/disk-files.js).
// Both have these functions:
//
//   read(name)              returns { text, tag }, or null if there is no such file. The tag is
//                           different after every change.
//   write(name, text, tag)  saves a file. If there is a tag, the file must still have it, or this
//                           throws an error. Null means that there must be no such file yet.
//   remove(name)

import { setTimeout as wait } from 'node:timers/promises';
import { firstSettings, newDay } from './match.js';

const DATA = 'sports-vote.json';
const LOCK = 'admin-lock.json';
const replayFile = (id) => `replays/${id}.json`;

// Vercel's free plan allows 10,000 file reads a month, but a million looks into the cache that all
// servers share. So servers tell each other the news there, and rarely open the file.
const LOOK_PAUSE = 700; // milliseconds between two looks into the cache
const CACHE_SECONDS = 3600;
const openPauses = {
  // Milliseconds until a server opens the file, although it has heard no news. With the cache, it
  // is enough if one of the servers does it.
  game: { withCache: 15_000, withoutCache: 3_000 },
  quiet: { withCache: 600_000, withoutCache: 60_000 },
};

const ONLINE_TIME = 75_000; // Quiet pages only ask for news once a minute.
const ONLINE_PAUSE = 20_000; // how old the news about who is online may get
const LOCK_TIME = 15_000; // how long a server remembers that it has seen the lock

const bibColors = ['#e5383b', '#2563eb', '#facc15', '#7c3aed', '#1f2937', '#f8fafc'];

const firstData = () => ({
  savedAt: Date.now(), // also tells which of two copies is newer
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
});

/** An older version of the app may have saved the data without the newest settings. */
function complete(data) {
  const settings = { ...firstSettings, ...data.next.settings };
  return { savedAt: 0, ...data, next: { ...data.next, settings } };
}

/** A game without a time limit can stand still for days. After half an hour, it's quiet too. */
const isBusy = ({ match, savedAt }) =>
  match?.phase === 'playing' && Date.now() - savedAt < 30 * 60_000;

/** On a PC there is only one server, which needs no cache. */
const noCache = { get: async () => null, set: async () => {} };

/** The app also works without the cache, so a problem with it is only written to the logs. */
const forgiving = (cache) => ({
  get: (key) => cache.get(key).catch(console.error),
  set: (key, value) => cache.set(key, value, { ttl: CACHE_SECONDS }).catch(console.error),
});

export function openStore({ files, cache: sharedCache = noCache }) {
  const cache = forgiving(sharedCache);
  let known = null; // the newest data this server has seen
  let openedAt = 0; // when this server last opened the file
  let checkedAt = 0; // when any server did
  let lookedAt = 0;
  let looking = null;
  let problem = new Error('The data has not been read yet.'); // or why the last look failed
  let queue = Promise.resolve();
  let lockSeenAt = 0;
  const lastSeen = {}; // account -> when it last had a page open
  const replays = new Map();

  /** Never goes back to older data, even if answers overtake each other. */
  function take(data) {
    if (!known || data.savedAt > known.savedAt) known = data;
  }

  async function openFile() {
    openedAt = Date.now();
    checkedAt = openedAt;
    const file = await files.read(DATA);
    // Without a file the app is new, or somebody deleted the file to start again.
    const data = file ? complete(JSON.parse(file.text)) : firstData();
    take(data);
    return { data, tag: file ? file.tag : null, text: file?.text };
  }

  async function share() {
    const data = known;
    await cache.set('data', data);
    await shareNews(data);
  }

  const shareNews = ({ savedAt } = known) =>
    cache.set('news', { savedAt, checkedAt, lastSeen });

  async function look() {
    try {
      await findNews();
    } catch (error) {
      console.error(error);
      problem = error;
    }
    lookedAt = Date.now();
    looking = null;
  }

  /** Asks the cache what the other servers know, and tells them what they don't know. */
  async function findNews() {
    const news = await cache.get('news');
    if (news) {
      checkedAt = Math.max(checkedAt, news.checkedAt);
      for (const id in news.lastSeen) {
        lastSeen[id] = Math.max(news.lastSeen[id], lastSeen[id] ?? 0);
      }
      if (!known || known.savedAt < news.savedAt) {
        const copy = await cache.get('data');
        if (copy) take(complete(copy));
      }
    }

    if (mustOpenFile(news)) {
      await openFile();
      await share();
    } else if (known && news) {
      const isNewHere = (id) => lastSeen[id] - (news.lastSeen[id] ?? 0) > ONLINE_PAUSE;
      if (news.savedAt < known.savedAt) await share();
      else if (Object.keys(lastSeen).some(isNewHere)) await shareNews();
    }
  }

  function mustOpenFile(news) {
    // If there is no copy of the newest data, or if the last try failed, it's urgent.
    if (!known || known.savedAt < news?.savedAt) {
      return Date.now() - openedAt >= openPauses.game.withoutCache;
    }
    const pauses = isBusy(known) ? openPauses.game : openPauses.quiet;
    return Date.now() - checkedAt >= (news ? pauses.withCache : pauses.withoutCache);
  }

  async function save(change) {
    let file = await openFile();
    for (let tries = 1; ; tries++) {
      const next = structuredClone(file.data);
      const result = change(next);
      if (JSON.stringify(next) === JSON.stringify(file.data)) return result;

      next.savedAt = Math.max(Date.now(), file.data.savedAt + 1);
      const text = JSON.stringify(next);
      try {
        // The replay goes first, so that every match day in the history has one.
        if (result?.frames) await files.write(replayFile(result.id), JSON.stringify(result));
        await files.write(DATA, text, file.tag);
      } catch (error) {
        await wait(Math.random() * 20 * tries);
        const { tag } = file;
        file = await openFile();
        // If nobody else has changed the file, another try would fail as well.
        if (file.tag === tag || tries === 20) throw error;
        // If the text is ours, the file was saved, and only the answer got lost.
        if (file.text !== text) continue;
      }
      take(next);
      await share();
      return result;
    }
  }

  return {
    /**
     * Returns the newest data, which must not be changed directly. It can be a moment old,
     * unless this is urgent.
     */
    async read({ isUrgent = false } = {}) {
      if (isUrgent || Date.now() - lookedAt >= LOOK_PAUSE) {
        looking ??= look(); // Pages that ask at the same time share one look.
        await looking;
      }
      // Without any data, the app must not look as if it were new.
      if (!known) throw problem;
      return known;
    },

    /**
     * Changes a copy of the data and saves it. If the change throws, nothing happens. If it
     * returns a replay, the replay is stored as well. The change can run more than once, if
     * another server was faster.
     */
    update(change) {
      // One after another, so that a server never has to compete with itself.
      const result = queue.then(() => save(change));
      queue = result.catch(() => {});
      return result;
    },

    /** Returns the replay as JSON text, or null if there is none. */
    async readReplay(id) {
      // Everybody can watch replays as often as they like, so each server only reads them once.
      if (!replays.has(id)) replays.set(id, (await files.read(replayFile(id)))?.text ?? null);
      return replays.get(id);
    },

    async removeReplay(id) {
      await files.remove(replayFile(id));
      replays.delete(id);
    },

    async isLocked() {
      if (Date.now() - lockSeenAt < LOCK_TIME) return true;
      const isLocked = Boolean(await files.read(LOCK));
      if (isLocked) lockSeenAt = Date.now();
      return isLocked;
    },

    async lock() {
      const note = 'Only delete this file if the admin password is lost. Then open /setup.';
      await files.write(LOCK, JSON.stringify({ note }));
      lockSeenAt = Date.now();
    },

    /** Remembers that this account has a page open. The next look tells the other servers. */
    markOnline(account) {
      lastSeen[account] = Date.now();
    },

    /** Returns the accounts that have a page open. */
    online: () => Object.keys(lastSeen).filter((id) => Date.now() - lastSeen[id] < ONLINE_TIME),
  };
}
