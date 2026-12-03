import { promises as fs } from 'fs';
import path from 'path';

// Stores each object as a file in `dir`. Object names are validated by credential-store.js.
export function createFileSource({ dir }) {
  return {
    async read(name) {
      try {
        return await fs.readFile(path.join(dir, name), 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') {
          return null;
        }
        throw e;
      }
    },

    async write(name, body) {
      const file = path.join(dir, name);
      await fs.writeFile(file, body);
      return file;
    },
  };
}
