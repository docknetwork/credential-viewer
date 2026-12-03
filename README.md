# Credential Viewer

A small, self-hosted web viewer for [W3C Verifiable Credentials](https://www.w3.org/TR/vc-data-model/).
Give each credential a URL; people who open it get a rendered certificate page, and API clients
(`Accept: application/json`) get the credential JSON.

Rendering uses [prettyvc](https://github.com/docknetwork/prettyvc), including its
[Liquid](https://liquidjs.com/) templates (`credential.prettyVC`).

The viewer runs entirely on your own infrastructure. It reads credentials from **your** storage
and calls no external services.

## Quick start

```bash
npm install
npm run dev          # http://127.0.0.1:3001
```

- `http://127.0.0.1:3001/demo`: a plain credential from `data/credentials/demo.json`
- With `CREDENTIAL_STORE=encrypted-file npm run dev`, `http://127.0.0.1:3001/demo-locked` is a
  password-protected credential (password `s3cret-pass`)

Configuration is via environment variables; see [example.env](example.env).

## How a request is served

```
GET /<key>                         id = ${CREDENTIAL_BASE_URI}/<key>
  -> credentialStore.get(id, { password })
  -> Accept: text/html ?  render page (+ verifier.verify(credential) for the badge)
                       :  credential JSON
```

The password comes from the password form (POST field `p`) or from a share link
(`?p=<base64 password>`).

## Plugging in your storage

Edit [src/adapters.js](src/adapters.js). A credential store is one async function:

```js
export const credentialStore = {
  async get(id, { password }) {
    // return { credential }  -> a JSON-LD credential object or a JWT string
    // return null            -> 404
    // throw new PasswordRequiredError() -> show the password form
    // throw new InvalidPasswordError()  -> show the form again with an error
  },
};
```

The store decides what a password means. Two examples are included:

| Store | Password model | Files |
|---|---|---|
| [file-store.js](src/stores/file-store.js) | none | `data/credentials/<key>.json` |
| [encrypted-file-store.js](src/stores/encrypted-file-store.js) | the password **decrypts** the credential (scrypt + AES-256-GCM) | `data/credentials/<key>.enc.json` |
| [memory-store.js](src/stores/memory-store.js) | the password is an **access check** | in memory (used by tests) |

To encrypt a credential for the encrypted-file store and get its share links:

```bash
CREDENTIAL_PASSWORD='...' node scripts/encrypt-credential.mjs credential.json my-key
```

The password is read from the environment so that it does not end up in shell history. If it is
not set, a random password is generated.

## The "Verified" badge

**The viewer performs no cryptographic verification.** The badge shows whatever your verifier
returns:

```js
export const verifier = {
  async verify(credential) {
    return { verified: true };                 // green "Verified" badge
    // return { verified: false, error: '...' } // red "Invalid Credential" badge
    // return null                              // no badge
  },
};
```

By default no badge is shown. Set `SHOW_VERIFIED_BADGE=true` to mark every credential your store
returns as verified. Do this only when everything in your store was verified (or issued) by you.
Set `VERIFIED_TOOLTIP` to describe what "verified" means for your deployment.

## Security notes

- **Inline credentials** (`?d=<base64>` or POST body `d`) let anyone render arbitrary content,
  including a "Verified" badge, on your domain. They are off unless `ALLOW_INLINE_CREDENTIALS=true`.
- **Password guessing:** rate-limit requests at your proxy or WAF. Scrypt slows offline
  guessing; it does not stop online guessing.
- **Share links with `?p=`** put the password in the URL, so it can show up in browser
  history and server logs. `Referrer-Policy: no-referrer` is set so that it does not leak to
  linked sites.
- **Caching:** responses are `private, no-store` unless `CACHE_SECONDS` is set, and
  password-protected responses are never cached publicly.
- Everything taken from the credential that the viewer adds to the page (issuer name, DID, logo)
  is HTML-escaped, and image URLs must be `https:` or inline raster `data:` URLs. prettyvc runs
  Liquid template output through `sanitize-html`.

## Development

```bash
npm test        # vitest with coverage
npm run lint
npm run build
```

## License

[MIT](LICENSE)
