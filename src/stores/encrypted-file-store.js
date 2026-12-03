import crypto from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { InvalidPasswordError, PasswordRequiredError } from '../errors.js';

const KEY_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveKey(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

// Encrypts a credential (JSON object or JWT string) with a password. The password is the
// only way to read it back: nothing on the server can decrypt it without the viewer's input.
export async function encryptCredential(credential, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await deriveKey(password, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = typeof credential === 'string' ? credential : JSON.stringify(credential);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    v: 1,
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export async function decryptCredential(envelope, password) {
  if (!envelope || envelope.v !== 1 || envelope.kdf !== 'scrypt') {
    throw new Error('Unsupported credential envelope');
  }
  const key = await deriveKey(password, Buffer.from(envelope.salt, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  let plaintext;
  try {
    plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch (e) {
    throw new InvalidPasswordError();
  }
  const trimmed = plaintext.trim();
  return trimmed.startsWith('{') ? JSON.parse(trimmed) : trimmed;
}

// Example store with the same model as Truvera's hosted credentials: each credential is
// encrypted at rest and the viewer's password is the decryption key.
// Files live at `${dir}/${key}.enc.json` (create them with scripts/encrypt-credential.js).
//
// The password is requested before the store is checked, so the existence of an ID is not
// revealed to anyone without a password. Rate-limit password attempts in front of this
// (reverse proxy / WAF) — scrypt slows guessing but does not stop it.
export function createEncryptedFileStore({ dir }) {
  return {
    async get(id, { password } = {}) {
      if (!password) {
        throw new PasswordRequiredError();
      }

      const key = String(id).split('/').filter(Boolean).pop();
      if (!key || !KEY_PATTERN.test(key)) {
        return null;
      }

      let contents;
      try {
        contents = await fs.readFile(path.join(dir, `${key}.enc.json`), 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') {
          return null;
        }
        throw e;
      }

      return { credential: await decryptCredential(JSON.parse(contents), password) };
    },
  };
}
