import crypto from 'crypto';
import { InvalidPasswordError } from '../errors.js';

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveKey(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

// Stored text is either credential JSON or a JWT string.
export function parseCredential(text) {
  const trimmed = String(text).trim();
  return trimmed.startsWith('{') ? JSON.parse(trimmed) : trimmed;
}

// Encrypts a credential (JSON object or JWT string) with a password (scrypt + AES-256-GCM).
// No password or password hash is stored: the password is the only way to read it back.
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

// A wrong password fails the GCM authentication check, which is how it is detected.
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
  return parseCredential(plaintext);
}
