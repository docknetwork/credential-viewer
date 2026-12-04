import path from 'path';
import { PasswordRequiredError } from '../errors.js';
import { decryptCredential, parseCredential } from './envelope.js';
import { createFileSource } from './file-source.js';
import { createHttpSource } from './http-source.js';
import { decryptLegacyCredential, legacyObjectName } from './legacy-truvera.js';
import { createS3Source } from './s3-source.js';

const KEY_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

// The key is the last path segment of the credential ID.
export function keyFromId(id) {
  const key = String(id ?? '')
    .split('/')
    .filter(Boolean)
    .pop();
  return key && KEY_PATTERN.test(key) ? key : null;
}

export const isValidKey = (key) => KEY_PATTERN.test(String(key));

export const objectName = (key, encrypted) => `${key}${encrypted ? '.enc.json' : '.json'}`;

// A credential store over any source with `read(name) => string | null`. Sources that can be
// written to also have `write(name, body, { overwrite })`; the http source is read-only.
//
// encrypted: false  <key>.json holds the credential (JSON or JWT). No passwords.
// encrypted: true   <key>.enc.json holds an envelope from envelope.js. The viewer's password is
//                   the decryption key; nothing about the password is stored, and a wrong one
//                   is detected by decryption failing. The password is requested before the
//                   source is read, so whether an ID exists is not revealed without one.
//
// legacyBaseUris: also serve credentials exported from Truvera (see legacy-truvera.js). For a
// key with no <key>.enc.json, each `${base}/${key}` is tried as the original credential ID.
export function createCredentialStore({ source, encrypted = false, legacyBaseUris = [] }) {
  if (legacyBaseUris.length && !encrypted) {
    throw new Error(
      'LEGACY_CREDENTIAL_BASE_URIS requires CREDENTIALS_ENCRYPTED=true (Truvera credentials are ' +
        'always password-protected)'
    );
  }
  return {
    async get(id, { password } = {}) {
      if (encrypted && !password) {
        throw new PasswordRequiredError();
      }
      const key = keyFromId(id);
      if (!key) {
        return null;
      }
      const contents = await source.read(objectName(key, encrypted));
      if (contents == null) {
        for (const base of legacyBaseUris) {
          const legacy = await source.read(legacyObjectName(`${base}/${key}`));
          if (legacy != null) {
            return { credential: decryptLegacyCredential(legacy, password) };
          }
        }
        return null;
      }
      return {
        credential: encrypted
          ? await decryptCredential(JSON.parse(contents), password)
          : parseCredential(contents),
      };
    },
  };
}

export function createSourceFromConfig(config) {
  switch (config.credentialStore) {
    case 'file':
      return createFileSource({
        dir: config.credentialsDir || path.join(process.cwd(), 'data', 'credentials'),
      });
    case 's3':
      return createS3Source(config.s3);
    case 'http':
      return createHttpSource({ baseUrl: config.credentialsUrl });
    default:
      throw new Error(
        `Unknown CREDENTIAL_STORE "${config.credentialStore}" (use file, s3 or http)`
      );
  }
}

export function createStoreFromConfig(config) {
  return createCredentialStore({
    source: createSourceFromConfig(config),
    encrypted: config.encryptedCredentials,
    legacyBaseUris: config.legacyCredentialBaseUris,
  });
}
