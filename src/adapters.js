import { getConfig } from './config.js';
import { createStoreFromConfig } from './stores/credential-store.js';
import { alwaysVerified, noBadge } from './verifiers.js';

// ---------------------------------------------------------------------------------------------
// Integration point. The defaults are configured by environment variables (see example.env):
// a file or S3 store, holding plaintext or password-encrypted credentials. Replace either
// export with your own implementation if those do not fit.
//
// credentialStore.get(id, { password }) =>
//   { credential }                 credential is a JSON-LD object or a JWT string
//   null                           not found
//   throw PasswordRequiredError    prompt the viewer for a password
//   throw InvalidPasswordError     re-prompt with an error
//
// verifier.verify(credential) => { verified, error? } | null (null hides the badge)
// ---------------------------------------------------------------------------------------------

const config = getConfig();

export const credentialStore = createStoreFromConfig(config);

export const verifier = config.showVerifiedBadge ? alwaysVerified : noBadge;
