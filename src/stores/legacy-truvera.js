import crypto from 'crypto';
import nacl from 'tweetnacl';
import { InvalidPasswordError } from '../errors.js';
import { parseCredential } from './envelope.js';

// Reads credentials exported from Truvera's hosted credential storage, unchanged, so that
// existing passwords keep working without anyone re-encrypting anything.
//
// Storage name: `${host of the credential ID}/${sha256(credential ID)}`, for example
// `creds.truvera.io/c23cf5...`. The credential ID is the full original URL, such as
// `https://creds.truvera.io/0060df...`.
//
// Contents: hex-encoded NaCl secretbox (XSalsa20-Poly1305) of encodeURIComponent(JSON), with a
// fixed nonce. The key is md5(password + 'DOCK') as 32 hex characters, or for the oldest
// credentials the password itself padded with '0' to 32 characters.
//
// This format is much weaker than envelope.js: a guess costs microseconds rather than tens of
// milliseconds, so keep these files private and rate-limit password attempts.

const NONCE = Buffer.from('DOCK'.padEnd(24), 'utf8');

export function legacyObjectName(credentialId) {
  const { host } = new URL(credentialId);
  const hash = crypto.createHash('sha256').update(credentialId).digest('hex');
  return `${host}/${hash}`;
}

function legacyKeys(password) {
  const hashed = crypto.createHash('md5').update(`${password}DOCK`).digest('hex');
  const keys = [Buffer.from(hashed, 'utf8')];
  const padded = Buffer.from(String(password).padEnd(32, '0'), 'utf8');
  if (padded.length === 32) {
    keys.push(padded);
  }
  return keys;
}

export function decryptLegacyCredential(contents, password) {
  const hex = String(contents).trim();
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex) || hex.length < 2 * nacl.secretbox.overheadLength) {
    throw new Error('Unsupported legacy credential format');
  }
  const box = Buffer.from(hex, 'hex');
  for (const key of legacyKeys(password)) {
    const plain = nacl.secretbox.open(box, NONCE, key);
    if (plain) {
      const text = decodeURIComponent(Buffer.from(plain).toString('utf8'));
      // Truvera strips this control character before parsing; some stored credentials have it.
      return parseCredential(text.replaceAll('\x19', ''));
    }
  }
  throw new InvalidPasswordError();
}

// For tests and fixtures only: produces the same output as Truvera's encryptString.
export function encryptLegacyCredential(credential, password) {
  const text = encodeURIComponent(
    typeof credential === 'string' ? credential : JSON.stringify(credential)
  );
  const [key] = legacyKeys(password);
  return Buffer.from(nacl.secretbox(Buffer.from(text, 'utf8'), NONCE, key)).toString('hex');
}
