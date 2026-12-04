import crypto from 'crypto';
import { ensureJSONVC } from './ensure-json-vc.js';
import { shareLink } from './share-link.js';
import { isValidKey, objectName } from './stores/credential-store.js';
import { encryptCredential } from './stores/envelope.js';

const MIN_TOKEN_LENGTH = 32;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 1024;
const NAME_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

// Parses STORE_API_TOKENS ("name:token,name:token") into [{ name, token }].
// Throws on anything malformed or weak so a bad setting fails loudly instead of silently
// leaving the API open or broken.
export function parseApiTokens(value) {
  const entries = String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const tokens = entries.map((entry) => {
    const colon = entry.indexOf(':');
    const name = colon > 0 ? entry.slice(0, colon) : '';
    const token = colon > 0 ? entry.slice(colon + 1) : '';
    if (!NAME_PATTERN.test(name) || !token) {
      throw new Error(
        'STORE_API_TOKENS must look like "name:token,name:token" (names: letters, numbers, . _ -)'
      );
    }
    if (token.length < MIN_TOKEN_LENGTH) {
      throw new Error(
        `STORE_API_TOKENS: the token for "${name}" is shorter than ${MIN_TOKEN_LENGTH} characters. ` +
          'Generate one with: npm run generate-token'
      );
    }
    return { name, token };
  });
  const names = new Set(tokens.map((t) => t.name));
  if (names.size !== tokens.length) {
    throw new Error('STORE_API_TOKENS: each name may appear only once');
  }
  return tokens;
}

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

// Returns the caller name for a valid token, or null. Checks every token so the time taken
// does not depend on which one matched.
function authenticate(req, tokens) {
  const header = (req.headers && req.headers.authorization) || '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) {
    return null;
  }
  const given = digest(match[1]);
  let caller = null;
  for (const { name, token } of tokens) {
    if (crypto.timingSafeEqual(given, digest(token)) && !caller) {
      caller = name;
    }
  }
  return caller;
}

function looksLikeCredential(raw) {
  try {
    const vc = ensureJSONVC(raw);
    return Boolean(vc && typeof vc === 'object' && vc.type);
  } catch (e) {
    return false;
  }
}

// POST /api/credentials: encrypts a credential with a password and saves it to the store.
//
//   Authorization: Bearer <token from STORE_API_TOKENS>
//   { "credential": {...} | "<jwt>", "password"?: "...", "key"?: "..." }
//
// 201 { key, id, url, shareUrl, password? }: password is included only if it was generated.
// The credential is always stored encrypted, and an existing key is never overwritten (409).
export function createStoreHandler({ source, config }) {
  const tokens = parseApiTokens(config.storeApiTokens);
  if (tokens.length && typeof source.write !== 'function') {
    throw new Error(
      `STORE_API_TOKENS is set but CREDENTIAL_STORE=${config.credentialStore} is read-only. ` +
        'The store API needs CREDENTIAL_STORE=file or s3.'
    );
  }
  if (tokens.length && !config.encryptedCredentials) {
    throw new Error(
      'STORE_API_TOKENS is set but CREDENTIALS_ENCRYPTED is not "true". The store API saves ' +
        'encrypted credentials, which the viewer only reads with CREDENTIALS_ENCRYPTED=true.'
    );
  }

  return async function storeHandler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');

    if (!tokens.length) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const caller = authenticate(req, tokens);
    if (!caller) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      res.status(401).json({ error: 'Missing or invalid API token' });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Send a JSON object with Content-Type: application/json' });
      return;
    }

    const { credential, password, key } = body;
    if (!looksLikeCredential(credential)) {
      res.status(422).json({
        error: '"credential" must be a credential JSON object (with a "type") or a JWT string',
      });
      return;
    }
    if (
      password !== undefined &&
      (typeof password !== 'string' ||
        password.length < MIN_PASSWORD_LENGTH ||
        password.length > MAX_PASSWORD_LENGTH)
    ) {
      res.status(400).json({
        error: `"password" must be a string of ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters`,
      });
      return;
    }
    if (key !== undefined && (typeof key !== 'string' || !isValidKey(key))) {
      res.status(400).json({
        error: '"key" must be 1 to 128 characters: letters, numbers, "-" or "_"',
      });
      return;
    }

    const finalKey = key || crypto.randomBytes(16).toString('base64url');
    const finalPassword = password || crypto.randomBytes(18).toString('base64url');

    try {
      const envelope = await encryptCredential(credential, finalPassword);
      await source.write(objectName(finalKey, true), JSON.stringify(envelope), {
        overwrite: false,
      });
    } catch (e) {
      if (e.code === 'ALREADY_EXISTS') {
        res.status(409).json({ error: `A credential with key "${finalKey}" already exists` });
        return;
      }
      console.error('Store API: failed to save credential', e);
      res.status(500).json({ error: 'Unable to save credential' });
      return;
    }

    console.warn(`Store API: "${caller}" stored credential ${finalKey}`);

    const url = `${config.siteUrl}/${finalKey}`;
    res.status(201).json({
      key: finalKey,
      id: `${config.credentialBaseUri}/${finalKey}`,
      url,
      shareUrl: shareLink(url, finalPassword),
      ...(!password && { password: finalPassword }),
    });
  };
}
