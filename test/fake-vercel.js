// Stands in for Vercel. The tests use Vercel's real packages, but their requests end here. Answers
// take a random moment, so that requests overtake each other like on a real network.

import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { openBlobFiles } from '../src/blob-files.js';

const blobStores = new Map();
const realFetch = globalThis.fetch;

globalThis.fetch = async (address, options = {}) => {
  const url = new URL(address);
  const headers = new Headers(options.headers);
  const storeId = /^(\w+)\.private\.blob\.vercel-storage\.com$/.exec(url.hostname)?.[1];
  if (storeId) return blobStores.get(storeId).download(url, headers);
  if (url.href.startsWith('https://vercel.com/api/blob')) {
    const store = blobStores.get(headers.get('x-vercel-blob-store-id'));
    return store.change(url, headers, options);
  }
  return realFetch(address, options);
};

const refuse = (status, code, message) =>
  Response.json({ error: { code, message } }, { status });

/** A private Blob store. Set token to something else to make it refuse every request. */
export function fakeBlobStore() {
  const id = `store${blobStores.size + 1}`;
  const files = new Map(); // name -> { text, etag }
  const store = {
    id,
    token: `vercel_blob_rw_${id}_secret`,
    files,
    reads: [], // the names of all files that were read
    saves: [],
    answerGetsLost: false, // true: the next save works, but its answer never arrives

    async download(url, headers) {
      const name = url.pathname.slice(1);
      store.reads.push(name);
      await wait(Math.random() * 4);
      if (headers.get('authorization') !== `Bearer ${store.token}`) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.searchParams.get('cache') !== '0') throw new Error('This could be an old version.');
      const file = files.get(name);
      await wait(Math.random() * 4);
      if (!file) return new Response('Not found', { status: 404 });
      const isCompressed = headers.get('accept-encoding') !== 'identity';
      return new Response(file.text, { headers: { ETag: `${isCompressed ? 'W/' : ''}${file.etag}` } });
    },

    async change(url, headers, { body, method }) {
      await wait(Math.random() * 4);
      if (headers.get('authorization') !== `Bearer ${store.token}`) {
        return refuse(403, 'forbidden', 'Forbidden');
      }
      if (method === 'POST' && url.pathname.endsWith('/delete')) {
        for (const name of JSON.parse(body).urls) files.delete(name);
        return Response.json({});
      }
      const name = url.searchParams.get('pathname');
      const etag = files.get(name)?.etag;
      const wanted = headers.get('x-if-match');
      store.saves.push(name);
      if (headers.get('x-vercel-blob-access') !== 'private') {
        return refuse(400, 'bad_request', 'Cannot use public access on a private store.');
      }
      if (wanted && wanted !== etag) return refuse(412, 'precondition_failed', 'ETag mismatch');
      if (etag && headers.get('x-allow-overwrite') !== '1') {
        return refuse(400, 'bad_request', 'This blob already exists.');
      }
      files.set(name, { text: body, etag: `"${randomUUID()}"` });
      await wait(Math.random() * 4);
      if (store.answerGetsLost) {
        store.answerGetsLost = false;
        return refuse(503, 'service_unavailable');
      }
      return Response.json({ etag: files.get(name).etag, pathname: name });
    },
  };
  blobStores.set(id, store);
  return store;
}

/** The cache that all servers share. */
export function fakeCache() {
  const entries = new Map();
  return {
    async get(key) {
      await wait(Math.random() * 2);
      const entry = entries.get(key);
      return entry && entry.until > Date.now() ? JSON.parse(entry.json) : null;
    },
    async set(key, value, { ttl }) {
      const entry = { json: JSON.stringify(value), until: Date.now() + ttl * 1000 };
      await wait(Math.random() * 2);
      entries.set(key, entry);
    },
  };
}

/** What every server on Vercel gets: the same files and the same cache. */
export function fakeVercel() {
  const blob = fakeBlobStore();
  return { blob, cache: fakeCache(), files: openBlobFiles({ token: blob.token }) };
}
