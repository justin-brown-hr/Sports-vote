// The API: logins, moves, settings, history and replays. It works with web-standard requests and
// responses, so the same code runs on Vercel and on a PC.

import { createHash } from 'node:crypto';
import {
  SESSION_SECONDS,
  changeGroup,
  checkLogin,
  closeSession,
  createTryLimit,
  hashPassword,
  openSession,
  passwordMatches,
  sessionAccount,
  setAdmin,
  setAdminPassword,
  setGroupPassword,
} from './accounts.js';
import { gameList } from './games/index.js';
import {
  catchUp,
  changeSettings,
  isOverdue,
  openSwitchCards,
  play,
  removeResult,
  startMatch,
  stopMatch,
  takeBackSwitchCard,
  useSwitchCard,
  viewMatch,
} from './match.js';
import { RuleError, secureRandom } from './rules.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Returns a function that answers every request to an address under /api/. */
export function createApp({ store, random = secureRandom }) {
  const tries = createTryLimit();
  let catchingUp = null;

  // Actions return nothing, or a response if there is something to say.
  const openActions = {
    /** Creates the admin account. If there is one, its lock file has to be deleted first. */
    async setup(context) {
      const { address, body } = context;
      tries.count(address);
      const { admin } = await store.read();
      if (admin.passwordHash && (await store.isLocked())) throw adminExists();
      const hash = await hashPassword(body.password);
      // On a copy first, so that a mistake in the login ID doesn't close the lock again.
      setAdmin(structuredClone(await store.read()), body.loginId, hash);
      await store.lock();
      await store.update((db) => {
        // Of two people who do this at the same time, only the first one gets the account.
        if (db.admin.passwordHash !== admin.passwordHash) throw adminExists();
        setAdmin(db, body.loginId, hash);
      });
      return logIn(context, 'admin');
    },
    async login(context) {
      const { address, body } = context;
      tries.count(address);
      const account = await checkLogin(await store.read(), body.loginId, body.password);
      if (!account) throw new HttpError(401, 'Wrong login ID or password.');
      return logIn(context, account);
    },
    async logout({ account, request, token }) {
      if (account) await store.update((db) => closeSession(db, token));
      return json({}, { 'Set-Cookie': cookie(request, '', 0) });
    },
  };

  // Leads always act for their own group, whatever the request says.
  const leadActions = {
    play: ({ account, body }) => store.update((db) => play(db, account, body.move, random)),
    useSwitchCard: ({ account }) => store.update((db) => useSwitchCard(db, account)),
    takeBackSwitchCard: ({ account }) => store.update((db) => takeBackSwitchCard(db, account)),
  };

  const adminActions = {
    changeSettings: ({ body }) => store.update((db) => changeSettings(db, body)),
    changeGroup: ({ body: { group, ...changes } }) =>
      store.update((db) => changeGroup(db, group, changes)),
    async setGroupPassword({ body }) {
      const hash = await hashPassword(body.password);
      await store.update((db) => setGroupPassword(db, body.group, hash));
    },
    async changeAdminPassword({ body, token }) {
      const { admin } = await store.read();
      if (!(await passwordMatches(body.current, admin.passwordHash))) {
        throw new RuleError('Your current password is wrong.');
      }
      const hash = await hashPassword(body.password);
      await store.update((db) => setAdminPassword(db, hash, token));
    },
    startMatch: () => store.update((db) => startMatch(db, random)),
    stopMatch: () => store.update(stopMatch),
    async removeResult({ body }) {
      const { replayId } = await store.update((db) => removeResult(db, body.id));
      await store.removeReplay(replayId);
    },
  };

  async function logIn({ address, request }, account) {
    tries.clear(address);
    const token = await store.update((db) => openSession(db, account));
    return json({ account }, { 'Set-Cookie': cookie(request, token, SESSION_SECONDS) });
  }

  /** Nothing runs between requests, so the moves of late groups are made when somebody asks. */
  async function currentData(token) {
    let data = await store.read();
    // This browser may have logged in through another server a moment ago.
    if (token && !sessionAccount(data, token)) data = await store.read({ isUrgent: true });
    if (isOverdue(data)) {
      // All pages notice this at about the same time, but once is enough.
      catchingUp ??= store
        .update((db) => catchUp(db, random))
        .finally(() => {
          catchingUp = null;
        });
      await catchingUp;
    }
    return store.read();
  }

  async function act(name, request, token) {
    const body = await readBody(request);
    const account = sessionAccount(await currentData(token), token);
    // Vercel sets this header itself, so a visitor can't fake it.
    const address = request.headers.get('x-forwarded-for') ?? 'unknown';
    const context = { account, address, body, request, token };

    if (Object.hasOwn(openActions, name)) return openActions[name](context);
    if (Object.hasOwn(leadActions, name)) {
      if (!account) throw new HttpError(401, 'Log in first.');
      if (account === 'admin') throw new HttpError(403, 'Only group leads can do that.');
      await leadActions[name](context);
    } else if (Object.hasOwn(adminActions, name)) {
      if (account !== 'admin') throw new HttpError(403, 'Only the admin can do that.');
      await adminActions[name](context);
    } else {
      throw new HttpError(404, 'That action does not exist.');
    }
    return json({});
  }

  /** Sends the state, or nothing if the page already has it. */
  async function sendState(token, tagOfPage) {
    const data = await currentData(token);
    const account = sessionAccount(data, token);
    if (account) store.markOnline(account);
    const state = viewFor(data, account, store.online());
    const tag = createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 16);
    if (tag === tagOfPage) return new Response(null, { status: 204 });
    return json({ ...state, now: Date.now(), savedAt: data.savedAt, tag });
  }

  function viewFor(data, account, online) {
    const isAdmin = account === 'admin';
    const switchTo = openSwitchCards(data)[account];
    return {
      account, // 'admin', a group id, or null for spectators
      isNew: !data.admin.passwordHash,
      groups: data.groups.map(({ id, name, color, loginId, passwordHash }) => ({
        id,
        name,
        color,
        online: online.includes(id),
        ...(isAdmin && { loginId, hasPassword: Boolean(passwordHash) }),
      })),
      games: gameList,
      match: viewMatch(data, account),
      switchCard: switchTo ? { sport: switchTo, used: Boolean(data.next.claims[account]) } : null,
      ...(isAdmin && { next: data.next.settings }),
    };
  }

  async function sendHistory(token) {
    const data = await currentData(token);
    const account = sessionAccount(data, token);
    return json({ account, games: gameList, days: data.history.toReversed() });
  }

  async function sendReplay(id) {
    const { history } = await store.read();
    const day = history.find((one) => one.id === id);
    const replay = day && (await store.readReplay(day.replayId));
    if (!replay) throw new HttpError(404, 'There is no replay of this match day.');
    return new Response(replay, { headers: { 'Content-Type': 'application/json' } });
  }

  return async function answer(request) {
    try {
      const url = new URL(request.url);
      // vercel.json adds the path to the address, because all requests go to one function.
      const path = url.searchParams.get('path') ?? url.pathname.replace('/api/', '');
      const [name, id] = path.split('/');
      const token = /(?:^|;\s*)sid=([0-9a-f]{64})/.exec(request.headers.get('cookie') ?? '')?.[1];

      if (request.method === 'POST') return await act(name, request, token ?? null);
      if (request.method !== 'GET') throw new HttpError(405, 'Use GET or POST.');
      if (name === 'state') return await sendState(token ?? null, url.searchParams.get('have'));
      if (name === 'history') return await sendHistory(token ?? null);
      if (name === 'replay') return await sendReplay(id);
      throw new HttpError(404, 'That address does not exist.');
    } catch (error) {
      const status = error.status ?? (error instanceof RuleError ? 400 : 500);
      if (status >= 500) console.error(error);
      const message = status === 500 ? 'Something went wrong on the server.' : error.message;
      return json({ error: message }, {}, status);
    }
  };
}

const adminExists = () =>
  new HttpError(
    403,
    'There is already an admin account. If its password is lost, delete admin-lock.json first.',
  );

async function readBody(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new HttpError(415, 'Send the data as JSON.');
  }
  const text = await request.text();
  if (text.length > 10_000) throw new HttpError(413, 'That is too much data.');
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Handled below, together with JSON that isn't an object.
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'The data is not valid.');
  }
  return body;
}

function cookie(request, token, seconds) {
  // On an HTTPS page, the browser must never send the cookie over plain HTTP.
  const secure = request.headers.get('origin')?.startsWith('https://') ? ' Secure;' : '';
  return `sid=${token}; HttpOnly; SameSite=Strict;${secure} Path=/; Max-Age=${seconds}`;
}

function json(data, headers = {}, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
