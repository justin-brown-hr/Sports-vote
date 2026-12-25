// Keeps the app's files in Vercel Blob, the file storage of Vercel. src/store.js explains what
// each function does.

import { del, get, put } from '@vercel/blob';

const MAX_WAIT = 4000; // milliseconds for one request, before somebody sees an error

/** The message is for the people who use the app. The logs on Vercel show the cause. */
class StorageError extends Error {
  status = 503;

  constructor(cause) {
    const advice = 'If this keeps happening, check the Blob store and the logs on Vercel.';
    super(`The app can't use its storage right now. ${advice}`, { cause });
  }
}

/** On Vercel, the connected Blob store is found without a token. */
export function openBlobFiles({ token } = {}) {
  // Only a private store works, because nobody else may read these files.
  const options = () => ({
    access: 'private',
    token,
    abortSignal: AbortSignal.timeout(MAX_WAIT),
  });

  return {
    read: reportProblems(async (name) => {
      const file = await get(name, {
        ...options(),
        useCache: false, // The cached version can be a minute old.
        headers: { 'Accept-Encoding': 'identity' }, // Compressing the answer could change its ETag.
      });
      if (!file) return null;
      const tag = file.blob.etag.replace(/^W\//, '');
      if (!tag) throw new Error('Without an ETag, two servers could overwrite each other.');
      return { text: await new Response(file.stream).text(), tag };
    }),

    write: reportProblems(async (name, text, tag) => {
      await put(name, text, {
        ...options(),
        contentType: 'application/json',
        allowOverwrite: tag !== null,
        ...(tag && { ifMatch: tag }),
      });
    }),

    remove: reportProblems((name) => del(name, options())),
  };
}

function reportProblems(action) {
  return async (...args) => {
    try {
      return await action(...args);
    } catch (error) {
      throw new StorageError(error);
    }
  };
}
