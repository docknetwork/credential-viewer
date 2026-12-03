import { promises as fs } from 'fs';
import path from 'path';

const KEY_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

// Example store: one file per credential at `${dir}/${key}.json`, where key is the last
// path segment of the credential ID. The file holds either the credential JSON or a JWT string.
// No password support — see memory-store.js for that pattern.
export function createFileStore({ dir }) {
  return {
    async get(id) {
      const key = String(id).split('/').filter(Boolean).pop();
      if (!key || !KEY_PATTERN.test(key)) {
        return null;
      }

      let contents;
      try {
        contents = await fs.readFile(path.join(dir, `${key}.json`), 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') {
          return null;
        }
        throw e;
      }

      const trimmed = contents.trim();
      return { credential: trimmed.startsWith('{') ? JSON.parse(trimmed) : trimmed };
    },
  };
}
