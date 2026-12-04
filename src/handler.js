import { ensureJSONVC } from './ensure-json-vc.js';
import { errorPage, passwordPage } from './html.js';
import { renderCredentialPage } from './render.js';

function wantsHTML(req) {
  const accept = (req.headers && req.headers.accept) || '';
  return accept.indexOf('text/html') !== -1;
}

// `/:path*` is rewritten to the API route; Next passes the captured segments as `path`.
function requestedKey(req) {
  const { path } = req.query;
  const key = Array.isArray(path) ? path.join('/') : path;
  return key || '';
}

function decodeQueryPassword(value) {
  try {
    return Buffer.from(String(value), 'base64').toString('utf8');
  } catch (e) {
    return '';
  }
}

function inlineCredential(req) {
  if (req.query.d) {
    try {
      return JSON.parse(Buffer.from(String(req.query.d), 'base64').toString('utf8'));
    } catch (e) {
      return null;
    }
  }
  return (req.body && req.body.d) || null;
}

function setCacheHeaders(res, config, isProtected) {
  if (config.cacheSeconds > 0 && !isProtected) {
    res.setHeader(
      'Cache-Control',
      `public, s-maxage=${config.cacheSeconds}, max-age=${config.cacheSeconds}`
    );
  } else {
    res.setHeader('Cache-Control', 'private, no-store');
  }
}

function sendError(res, html, config, message, status) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (html) {
    res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(errorPage(message, config));
  } else {
    res.status(status).json({ error: message });
  }
}

function sendPasswordPrompt(res, html, config, message) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (html) {
    res.status(401).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(passwordPage(config, message));
  } else {
    res.status(401).json({ error: message || 'Password required' });
  }
}

export function createHandler({ store, verifier, config }) {
  return async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const html = wantsHTML(req);
    const key = requestedKey(req);
    // The viewer address for this credential: what the QR code encodes and what is passed to
    // the store and verifier as its ID. The default store only uses the key at the end.
    const id = key ? `${config.siteUrl}/${key}` : '';

    // From the password form (POST field `p`; share links submit their #p= fragment the same
    // way) or, for older share links and API clients, a base64 `?p=` query parameter. Prefer
    // POST: query strings end up in server and proxy logs.
    // `?password=` is accepted too, as Truvera's share links used it.
    const queryPassword = req.query.p || req.query.password;
    const password =
      (queryPassword && decodeQueryPassword(queryPassword)) || (req.body && req.body.p) || '';

    let raw = config.allowInlineCredentials ? inlineCredential(req) : null;

    if (!raw) {
      if (!id) {
        sendError(res, html, config, 'No credential ID provided', 400);
        return;
      }

      let record;
      try {
        record = await store.get(id, { password: password || undefined });
      } catch (e) {
        if (e.code === 'PASSWORD_REQUIRED') {
          sendPasswordPrompt(res, html, config);
          return;
        }
        if (e.code === 'INVALID_PASSWORD') {
          sendPasswordPrompt(res, html, config, 'Invalid password. Please try again.');
          return;
        }
        console.error('Credential store error', e);
        sendError(res, html, config, 'Unable to load credential', 500);
        return;
      }

      if (!record) {
        sendError(res, html, config, 'Credential not found', 404);
        return;
      }
      raw = record.credential;
    }

    let credential;
    try {
      credential = ensureJSONVC(raw);
    } catch (e) {
      sendError(res, html, config, 'Invalid credential', 422);
      return;
    }

    setCacheHeaders(res, config, Boolean(password));

    if (!html) {
      res.status(200).json(credential);
      return;
    }

    let verificationResult;
    try {
      verificationResult = await verifier.verify(credential, { raw, id });
    } catch (e) {
      console.error('Verifier error', e);
      verificationResult = { verified: false, error: 'Verification failed' };
    }

    const timezoneOffset = (req.headers && req.headers['x-timezone-offset']) || 0;
    const page = await renderCredentialPage(credential, {
      verificationResult,
      qrUrl: req.query.disableQR || !id ? '' : id,
      timezoneOffset,
      config,
    });

    res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(page);
  };
}
