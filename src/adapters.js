import path from 'path';
import { getConfig } from './config.js';
import { createEncryptedFileStore } from './stores/encrypted-file-store.js';
import { createFileStore } from './stores/file-store.js';
import { alwaysVerified, noBadge } from './verifiers.js';

// ---------------------------------------------------------------------------------------------
// Integration point. Replace these with your own implementations.
//
// credentialStore.get(id, { password }) =>
//   { credential }                 credential is a JSON-LD object or a JWT string
//   null                           not found
//   throw PasswordRequiredError    prompt the viewer for a password
//   throw InvalidPasswordError     re-prompt with an error
// The store decides what a password means: an access check, or the key that decrypts the
// credential (see stores/encrypted-file-store.js).
//
// verifier.verify(credential) => { verified, error? } | null (null hides the badge)
// ---------------------------------------------------------------------------------------------

const config = getConfig();
const dir = config.credentialsDir || path.join(process.cwd(), 'data', 'credentials');

export const credentialStore =
  config.credentialStore === 'encrypted-file'
    ? createEncryptedFileStore({ dir })
    : createFileStore({ dir });

export const verifier = config.showVerifiedBadge ? alwaysVerified : noBadge;
