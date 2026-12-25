// The API as a Vercel Function. vercel.json sends every address under /api/ here. Vercel serves
// the pages in public/ by itself.

import { getCache } from '@vercel/functions';
import { createApp } from '../src/app.js';
import { openBlobFiles } from '../src/blob-files.js';
import { openStore } from '../src/store.js';

// Vercel sets these when a Blob store is connected to the project. New projects only get the first.
const { BLOB_STORE_ID, BLOB_READ_WRITE_TOKEN } = process.env;

const noStorage = () =>
  Response.json(
    { error: 'The app has no storage yet. README.md explains how to add a Blob store on Vercel.' },
    { status: 503 },
  );

function openApp() {
  // The cache outlives a deployment, so a different Blob store needs a part of its own.
  const cache = getCache({ namespace: `sports-vote-${BLOB_STORE_ID}` });
  return createApp({ store: openStore({ files: openBlobFiles(), cache }) });
}

export default {
  fetch: BLOB_STORE_ID || BLOB_READ_WRITE_TOKEN ? openApp() : noStorage,
};
