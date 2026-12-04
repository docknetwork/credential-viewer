// Encrypts a credential and saves it to the configured store (CREDENTIAL_STORE=file or s3,
// with the same environment variables as the viewer), then prints its share links.
// With CREDENTIAL_STORE=http, which is read-only, the file is written to UPLOAD_DIR
// (default ./upload) for you to upload to CREDENTIALS_URL.
//
//   CREDENTIAL_PASSWORD=... node scripts/encrypt-credential.mjs <credential.json|.jwt> <key>
//
// If CREDENTIAL_PASSWORD is unset a random password is generated. The password is read from
// the environment rather than argv so it does not end up in shell history.
// The viewer must run with CREDENTIALS_ENCRYPTED=true to serve the result.
import crypto from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { getConfig } from '../src/config.js';
import { shareLink } from '../src/share-link.js';
import { createSourceFromConfig, isValidKey, objectName } from '../src/stores/credential-store.js';
import { encryptCredential, parseCredential } from '../src/stores/envelope.js';
import { createFileSource } from '../src/stores/file-source.js';

const [input, key] = process.argv.slice(2);
if (!input || !key || !isValidKey(key)) {
  console.error('Usage: node scripts/encrypt-credential.mjs <credential-file> <key [A-Za-z0-9_-]>');
  process.exit(1);
}

const config = getConfig();
const password = process.env.CREDENTIAL_PASSWORD || crypto.randomBytes(12).toString('base64url');

const credential = parseCredential(await fs.readFile(input, 'utf8'));
const envelope = await encryptCredential(credential, password);
const name = objectName(key, true);
let source = createSourceFromConfig(config);
let uploadTo = '';
if (typeof source.write !== 'function') {
  const dir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'upload');
  await fs.mkdir(dir, { recursive: true });
  source = createFileSource({ dir });
  uploadTo = new URL(encodeURIComponent(name), config.credentialsUrl.replace(/\/?$/, '/')).href;
}
const location = await source.write(name, `${JSON.stringify(envelope, null, 2)}\n`);

const link = `${config.siteUrl}/${key}`;
console.warn(`Wrote ${location}`);
if (uploadTo) {
  console.warn(`Upload it so that it is publicly readable at: ${uploadTo}`);
}
console.warn(`Link (prompts for password): ${link}`);
console.warn(`Link (password embedded):    ${shareLink(link, password)}`);
if (!process.env.CREDENTIAL_PASSWORD) {
  console.warn(`Generated password: ${password}`);
}
