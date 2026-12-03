# Credential Viewer

A small, self-hosted web viewer for [W3C Verifiable Credentials](https://www.w3.org/TR/vc-data-model/).
Give each credential a URL; people who open it get a rendered certificate page, and API clients
(`Accept: application/json`) get the credential JSON.

Rendering uses [prettyvc](https://github.com/docknetwork/prettyvc), including its
[Liquid](https://liquidjs.com/) templates (`credential.prettyVC`).

The viewer runs entirely on your own infrastructure. It reads credentials from **your** storage
(a directory or an S3 bucket) and calls no other services.

## Quick start

```bash
npm install
npm run dev          # http://127.0.0.1:3001
```

- `http://127.0.0.1:3001/demo`: a plain credential from `data/credentials/demo.json`
- With `CREDENTIALS_ENCRYPTED=true npm run dev`, `http://127.0.0.1:3001/demo-locked` is a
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

## Storage

Two settings choose how credentials are stored. Both are environment variables:

| | `CREDENTIALS_ENCRYPTED=false` (default) | `CREDENTIALS_ENCRYPTED=true` |
|---|---|---|
| `CREDENTIAL_STORE=file` (default) | `$CREDENTIALS_DIR/<key>.json` | `$CREDENTIALS_DIR/<key>.enc.json` |
| `CREDENTIAL_STORE=s3` | `s3://$S3_BUCKET/$S3_PREFIX<key>.json` | `s3://$S3_BUCKET/$S3_PREFIX<key>.enc.json` |

`<key>` is the last path segment of the credential ID. A plain `.json` file holds the
credential JSON or a JWT.

### Passwords

Passwords exist only in encrypted mode, and **no password or password hash is stored**. Each
credential is encrypted with its own password (scrypt + AES-256-GCM). When a viewer submits a
password, the viewer tries to decrypt the credential with it. A wrong password fails
decryption, and the form is shown again. As a result:

- The server cannot read a credential without its password, and a lost password cannot be
  recovered. Keep the original credential if you might need to reissue the link.
- Every attempt, right or wrong, costs one scrypt derivation (roughly 50–100 ms of CPU and
  32 MB of memory). Rate-limit at your proxy (see [Security notes](#security-notes)).
- The password is asked for before storage is read, so nobody without a password can tell
  whether a key exists.

To encrypt a credential, save it to the configured store and get its share links:

```bash
CREDENTIAL_PASSWORD='...' node scripts/encrypt-credential.mjs credential.json my-key
```

The script uses the same environment variables as the viewer, so with `CREDENTIAL_STORE=s3` it
uploads to the bucket. The password is read from the environment so that it does not end up in
shell history. If it is not set, a random password is generated.

### S3

```bash
CREDENTIAL_STORE=s3
S3_BUCKET=my-credentials
S3_PREFIX=credentials/      # optional
AWS_REGION=us-east-1
```

AWS credentials come from the standard SDK chain: `AWS_ACCESS_KEY_ID` /
`AWS_SECRET_ACCESS_KEY`, `AWS_PROFILE`, or an attached IAM role. The viewer needs
`s3:GetObject` on the prefix. It also needs `s3:ListBucket` on the bucket: without it, S3
answers 403 instead of 404 for missing keys, and the viewer shows an error instead of "not
found". The encrypt script also needs `s3:PutObject`. For S3-compatible services (MinIO,
Cloudflare R2), also set `S3_ENDPOINT` and, usually, `S3_FORCE_PATH_STYLE=true`.

The AWS SDK is loaded only when `CREDENTIAL_STORE=s3`.

### Other storage

To read from somewhere else, write a source with `read(name)` (return the object's text, or
`null` if it doesn't exist) and `write(name, body)` (used by the encrypt script), then wrap it
with `createCredentialStore` in [src/adapters.js](src/adapters.js). The password model above
still applies. [file-source.js](src/stores/file-source.js) and
[s3-source.js](src/stores/s3-source.js) are examples.

```js
export const credentialStore = createCredentialStore({ source: mySource, encrypted: true });
```

To change the password model as well, replace `credentialStore` entirely. It is one async
function:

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
