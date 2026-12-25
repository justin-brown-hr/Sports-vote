// The API as a Vercel Function. vercel.json sends every address under /api/ here. Vercel serves
// the pages in public/ by itself.

import { createApp } from '../src/app.js';
import { openRedisStore, redisSettings } from '../src/redis-store.js';

const database = redisSettings(process.env);

const noDatabase = () =>
  Response.json(
    { error: 'No database is connected yet. README.md explains how to add one on Vercel.' },
    { status: 503 },
  );

export default {
  fetch: database
    ? createApp({ store: openRedisStore(database), setupCode: process.env.SETUP_CODE })
    : noDatabase,
};
