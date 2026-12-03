import { promises as fs } from 'fs';
import path from 'path';
import { AlreadyExistsError } from '../errors.js';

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

    // With { overwrite: false }, throws AlreadyExistsError instead of replacing a file.
    async write(name, body, { overwrite = true } = {}) {
      const file = path.join(dir, name);
      try {
        await fs.writeFile(file, body, { flag: overwrite ? 'w' : 'wx' });
      } catch (e) {
        if (e.code === 'EEXIST') {
          throw new AlreadyExistsError();
        }
        throw e;
      }
      return file;
    },
  };
}
