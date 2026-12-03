// Encrypts a credential and saves it to the configured store (CREDENTIAL_STORE=file or s3,
// with the same environment variables as the viewer), then prints its share links.
//
//   CREDENTIAL_PASSWORD=... node scripts/encrypt-credential.mjs <credential.json|.jwt> <key>
//
// If CREDENTIAL_PASSWORD is unset a random password is generated. The password is read from
// the environment rather than argv so it does not end up in shell history.
// The viewer must run with CREDENTIALS_ENCRYPTED=true to serve the result.
import crypto from 'crypto';
import { promises as fs } from 'fs';
import { getConfig } from '../src/config.js';
import { createSourceFromConfig, isValidKey, objectName } from '../src/stores/credential-store.js';
import { encryptCredential, parseCredential } from '../src/stores/envelope.js';

const [input, key] = process.argv.slice(2);
if (!input || !key || !isValidKey(key)) {
  console.error('Usage: node scripts/encrypt-credential.mjs <credential-file> <key [A-Za-z0-9_-]>');
  process.exit(1);
}

const config = getConfig();
const password = process.env.CREDENTIAL_PASSWORD || crypto.randomBytes(12).toString('base64url');

const credential = parseCredential(await fs.readFile(input, 'utf8'));
const envelope = await encryptCredential(credential, password);
const location = await createSourceFromConfig(config).write(
  objectName(key, true),
  `${JSON.stringify(envelope, null, 2)}\n`,
);

const link = `${config.siteUrl}/${key}`;
const p = Buffer.from(password, 'utf8').toString('base64');
console.warn(`Wrote ${location}`);
console.warn(`Link (prompts for password): ${link}`);
console.warn(`Link (password embedded):    ${link}?p=${encodeURIComponent(p)}`);
if (!process.env.CREDENTIAL_PASSWORD) {
  console.warn(`Generated password: ${password}`);
}
