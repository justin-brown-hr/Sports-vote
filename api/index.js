// The API as a Vercel Function. vercel.json sends every address under /api/ here. Vercel serves
// the pages in public/ by itself.

import { getCache } from '@vercel/functions';
import { createApp } from '../src/app.js';
import { openCacheFiles } from '../src/cache-files.js';
import { openStore } from '../src/store.js';

// The cache outlives a deployment. With a different name here, the app starts again from zero.
const cache = getCache({ namespace: 'sports-vote-1' });

export default { fetch: createApp({ store: openStore({ files: openCacheFiles(cache), cache }) }) };
