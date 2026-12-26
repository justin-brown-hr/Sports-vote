// Keeps the app's files in a folder on this PC. src/store.js explains what each function does.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Only one running copy of the app may use the folder. Every function finishes its work in one go,
 * so nothing can change in between, and the files don't need tags.
 */
export function openFolder(folder) {
  return {
    async read(name) {
      try {
        return { text: readFileSync(path.join(folder, name), 'utf8') };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    /** Writes a second file and then renames it, so a crash can't leave half a file. */
    async write(name, text) {
      const file = path.join(folder, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(`${file}.new`, text, { mode: 0o600 });
      renameSync(`${file}.new`, file);
      return true;
    },

    async remove(name) {
      rmSync(path.join(folder, name), { force: true });
    },
  };
}
