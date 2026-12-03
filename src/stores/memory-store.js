import crypto from 'crypto';
import { InvalidPasswordError, PasswordRequiredError } from '../errors.js';

function sameSecret(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Example store keyed by full credential ID, with optional per-credential passwords.
// records: { [id]: { credential, password? } }
// A real store would keep only a password hash, or decrypt the credential with the password.
export function createMemoryStore(records = {}) {
  return {
    async get(id, { password } = {}) {
      const record = Object.prototype.hasOwnProperty.call(records, id) ? records[id] : null;
      if (!record) {
        return null;
      }
      if (record.password) {
        if (!password) {
          throw new PasswordRequiredError();
        }
        if (!sameSecret(password, record.password)) {
          throw new InvalidPasswordError();
        }
      }
      return { credential: record.credential };
    },
  };
}
