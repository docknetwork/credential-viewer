// Encrypts a credential for the encrypted-file store and prints its share link.
//
//   CREDENTIAL_PASSWORD=... node scripts/encrypt-credential.mjs <credential.json|.jwt> <key>
//
// If CREDENTIAL_PASSWORD is unset a random password is generated. The password is read from
// the environment rather than argv so it does not end up in shell history.
import crypto from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { encryptCredential } from '../src/stores/encrypted-file-store.js';

const [input, key] = process.argv.slice(2);
if (!input || !key || !/^[A-Za-z0-9_-]{1,128}$/.test(key)) {
  console.error('Usage: node scripts/encrypt-credential.mjs <credential-file> <key [A-Za-z0-9_-]>');
  process.exit(1);
}

const password = process.env.CREDENTIAL_PASSWORD || crypto.randomBytes(12).toString('base64url');
const dir = process.env.CREDENTIALS_DIR || path.join(process.cwd(), 'data', 'credentials');
const siteUrl = (process.env.SITE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');

const contents = (await fs.readFile(input, 'utf8')).trim();
const credential = contents.startsWith('{') ? JSON.parse(contents) : contents;
const outFile = path.join(dir, `${key}.enc.json`);
await fs.writeFile(outFile, `${JSON.stringify(await encryptCredential(credential, password), null, 2)}\n`);

const p = Buffer.from(password, 'utf8').toString('base64');
console.warn(`Wrote ${outFile}`);
console.warn(`Link (prompts for password): ${siteUrl}/${key}`);
console.warn(`Link (password embedded):    ${siteUrl}/${key}?p=${encodeURIComponent(p)}`);
if (!process.env.CREDENTIAL_PASSWORD) {
  console.warn(`Generated password: ${password}`);
}
