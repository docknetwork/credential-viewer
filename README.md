# Credential Viewer

A small web app you host yourself that shows
[W3C Verifiable Credentials](https://www.w3.org/TR/vc-data-model/) as certificate pages.

Each credential gets its own link, such as `https://credentials.example.com/abc123`. A person
who opens the link sees a rendered certificate. A program that asks for JSON
(`Accept: application/json`) gets the credential itself. Credentials can be public, or
password-protected so that only people with the password can open them.

Rendering uses [prettyvc](https://github.com/docknetwork/prettyvc), including its
[Liquid](https://liquidjs.com/) templates (`credential.prettyVC`).

The viewer runs entirely on your own infrastructure. It keeps credentials in **your** storage
(a folder on the server, or an Amazon S3 bucket) and calls no other services.

**Contents:** [Try the demo](#try-the-demo) ·
[What is demo-only](#what-is-demo-only) ·
[Choosing a setup](#choosing-a-setup) ·
[Production checklist](#production-checklist) ·
[Adding credentials](#adding-credentials) ·
[Storage](#storage) ·
[Moving from Truvera-hosted credentials](#moving-from-truvera-hosted-credentials) ·
[How passwords work](#how-passwords-work) ·
[The "Verified" badge](#the-verified-badge) ·
[Settings reference](#settings-reference) ·
[Security notes](#security-notes) ·
[Customizing](#customizing)

## Try the demo

You need [Node.js](https://nodejs.org/) 22.12 or later.

```bash
npm install
npm run dev
```

Then open these links:

- <http://127.0.0.1:3001/demo>: a public credential, read from `data/credentials/demo.json`.

To try a password-protected credential, stop the server (Ctrl+C) and start it again in
encrypted mode:

```bash
CREDENTIALS_ENCRYPTED=true npm run dev
```

- <http://127.0.0.1:3001/demo-locked>: asks for a password. The password is `s3cret-pass`.

## What is demo-only

The demo is for trying the viewer on your own computer. **Do not use any of the following in
production:**

| In the demo | Why it is not safe for production | In production |
|---|---|---|
| `npm run dev` | Development mode is slow, shows detailed errors and reloads on file changes. | `npm run build`, then `npm start`, behind HTTPS ([checklist](#production-checklist)) |
| Plain `http://` on `127.0.0.1` | Passwords and API tokens would travel unencrypted. | HTTPS only, with `SITE_URL` set to your public `https://` address |
| `data/credentials/demo.json` and `demo-locked.enc.json` | Sample data with a password that is published in this README. | Delete them, and store your own credentials |
| The password `s3cret-pass` | It is public. | A unique, generated password for each credential |
| The `data/credentials` folder in the project | Lost when the server or container is replaced. | An S3 bucket, or a folder on a backed-up persistent disk |
| No rate limiting | Password guessing is unlimited. | Rate limiting at your proxy or firewall |

## Choosing a setup

Before going to production, make three decisions.

**1. Should credentials be public or password-protected?**

- **Public** (`CREDENTIALS_ENCRYPTED=false`, the default): anyone with the link can see the
  credential. Credentials are stored unencrypted.
- **Password-protected** (`CREDENTIALS_ENCRYPTED=true`): each credential is encrypted with its
  own password, and the viewer asks for it. Recommended for anything personal. See
  [How passwords work](#how-passwords-work).

One viewer serves one mode. To offer both, run two viewers.

**2. Where should credentials be stored?**

- **S3** (`CREDENTIAL_STORE=s3`): recommended for production. Survives server replacement, and
  works with several viewer servers at once. Also works with S3-compatible services such as
  MinIO or Cloudflare R2.
- **Folder** (`CREDENTIAL_STORE=file`, the default): fine for a single server, as long as the
  folder is on a persistent, backed-up disk.
- **Public URL** (`CREDENTIAL_STORE=http`): the quickest setup. Credentials are files at public
  web addresses: a public S3 bucket, or any static web host. The viewer needs no AWS access, but
  **anyone can download the encrypted files**, so passwords must be long and random. See
  [Public bucket or static host](#public-bucket-or-static-host) for the trade-offs.

**3. How will credentials get into storage?**

- **Store API**: your issuing system sends each credential to the viewer over HTTPS, and the
  viewer encrypts and saves it. Easiest to integrate. Requires password-protected mode, and
  folder or S3 storage (not a public URL).
- **Write to storage directly**: your issuing system encrypts each credential and writes it to
  the bucket or folder itself. The viewer then never needs write access, which is safer.

Both are described in [Adding credentials](#adding-credentials).

## Production checklist

Work through these in order.

1. **Get the code onto your server** and install it:

   ```bash
   npm ci
   ```

2. **Create your settings file.** Copy [example.env](example.env) to `.env` and fill it in.
   Every setting is explained in that file and in the [settings reference](#settings-reference).
   At minimum, set:

   - `SITE_URL`: your public address, for example `https://credentials.example.com`
   - `CREDENTIALS_ENCRYPTED` and `CREDENTIAL_STORE` (see [Choosing a setup](#choosing-a-setup))
   - For S3: `S3_BUCKET`, `AWS_REGION` and AWS access (see [S3](#s3))
   - For the store API: `STORE_API_TOKENS` (see [Store API](#option-a-store-api))

   `.env` contains secrets. Never commit it to git (it is already in `.gitignore`), and limit who
   can read it on the server. If your hosting platform has a secrets manager, use it instead of
   a file.

3. **Remove the demo credentials** from `data/credentials/`, or point `CREDENTIALS_DIR` or
   `S3_BUCKET` somewhere that does not contain them.

4. **Build and start the viewer:**

   ```bash
   npm run build
   npm start          # listens on port 3001
   ```

   Run it under a process manager (systemd, Docker, PM2, or your platform's equivalent) so that
   it restarts after crashes and reboots.

5. **Put it behind an HTTPS reverse proxy** (nginx, Caddy, a cloud load balancer, or similar).
   Do not expose port 3001 to the internet directly. On the proxy:

   - Serve HTTPS only, and redirect plain HTTP to HTTPS.
   - **Rate-limit requests** per IP address, to slow down password guessing. Allow enough for
     normal use: opening a credential loads a few stylesheets and images too. A limit of around
     30 requests per minute per IP address is a reasonable start.
   - If anyone still uses older share links with `?p=` in them, make sure the proxy does not
     write full request URLs to logs that many people can read. Current share links (`#p=`)
     keep the password out of logs (see [How passwords work](#how-passwords-work)).

6. **Check it works:** store a test credential (see [Adding credentials](#adding-credentials)),
   open its link, and confirm that a wrong password is rejected.

7. **Back up your storage.** With S3, turn on
   [versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html). With a
   folder, include it in your server backups.

## Adding credentials

### Option A: Store API

The store API is a web address your issuing system can send credentials to. The viewer
encrypts each credential with a password and saves it, then returns the links to share.

The store API is **off by default**. It only works in password-protected mode, with folder or
S3 storage. With a public URL (`CREDENTIAL_STORE=http`) the viewer cannot write, so use
[Option B](#option-b-write-to-storage-directly) instead.

#### Turn it on

1. Generate a token for each system that will send credentials. Run this once per system:

   ```bash
   npm run generate-token
   ```

2. Add the tokens to your settings, each with a name you choose for that system:

   ```bash
   CREDENTIALS_ENCRYPTED=true
   STORE_API_TOKENS=issuing-service:Q2xhdWRl...,hr-portal:dGhpcyBp...
   ```

   The name appears in the viewer's log each time that system stores a credential, so you can
   tell who stored what.

3. Restart the viewer.

4. Give each system its own token, through a secure channel such as a password manager or
   secrets manager. Never send tokens by email or chat.

If `STORE_API_TOKENS` is set incorrectly (a missing name, a token shorter than 32 characters,
or encrypted mode turned off), the store API stops with an error in the viewer's log. The rest
of the viewer keeps working.

#### Send a credential

Send a `POST` request to `/api/credentials` with the token in the `Authorization` header:

```bash
curl -X POST https://credentials.example.com/api/credentials \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "credential": { "@context": ["https://www.w3.org/2018/credentials/v1"], "type": ["VerifiableCredential"], "...": "..." } }'
```

The JSON body has these fields:

| Field | Required | Description |
|---|---|---|
| `credential` | yes | The credential, as a JSON object (must have a `type`) or a JWT string. |
| `password` | no | The password for this credential, 8 to 1024 characters. If you leave it out, the viewer generates a strong one and returns it. |
| `key` | no | The last part of the credential's link (letters, numbers, `-` and `_`, up to 128 characters). If you leave it out, the viewer generates a random one. Set it when the credential's `id` already contains its link. |

A successful request returns `201 Created`:

```json
{
  "key": "q8cZ3Rk0b1Xv2nYp4LmA9w",
  "id": "https://credentials.example.com/q8cZ3Rk0b1Xv2nYp4LmA9w",
  "url": "https://credentials.example.com/q8cZ3Rk0b1Xv2nYp4LmA9w",
  "shareUrl": "https://credentials.example.com/q8cZ3Rk0b1Xv2nYp4LmA9w#p=...",
  "password": "Xk2...only included if the viewer generated it"
}
```

- `url` asks for the password when opened. Send the password separately, for example by a
  different channel.
- `shareUrl` has the password built in (after the `#`) and opens without asking. It is
  convenient, but anyone who gets the link can open the credential. Browsers never send the
  part after `#` to the server, so the password does not appear in server or proxy logs.
- **The viewer does not keep the password.** Pass it on (or save it) straight away. If it is
  lost, the credential cannot be opened, and you need to store it again under a new key.

Errors:

| Status | Meaning |
|---|---|
| `400` | The body is not JSON, or `password` or `key` is not valid. The response says which. |
| `401` | The token is missing or wrong. |
| `404` | The store API is off (`STORE_API_TOKENS` is not set). |
| `409` | A credential with this `key` already exists. Existing credentials are never replaced. Use a different key. |
| `413` | The request is larger than 256 KB. |
| `422` | `credential` is missing or does not look like a credential. |
| `500` | Saving failed. Details are in the viewer's log. |

#### Changing or removing a token

To replace a token without downtime:

1. Add the new token under a new name, for example `issuing-service-2026:<new token>`, and
   keep the old one. Restart the viewer.
2. Update the issuing system to use the new token.
3. Remove the old entry from `STORE_API_TOKENS` and restart the viewer.

To cut off a system immediately (for example, if its token leaked), remove its entry and
restart the viewer. Other systems are not affected.

### Option B: Write to storage directly

If you would rather the viewer never had write access, your issuing system can encrypt
credentials itself and write the result to the bucket, folder or web host. The file name is
`<key>.enc.json`, and the contents come from `encryptCredential` in
[src/stores/envelope.js](src/stores/envelope.js).

For occasional manual use, the encrypt script does this for you. It reads the same settings as
the viewer, so it writes to the same folder or bucket. With `CREDENTIAL_STORE=http` it cannot
upload, so it saves the file in `./upload` (or `UPLOAD_DIR`) and prints the address to upload
it to:

```bash
CREDENTIAL_PASSWORD='the password' node --env-file=.env scripts/encrypt-credential.mjs credential.json my-key
```

It prints the credential's links. If you leave out `CREDENTIAL_PASSWORD`, it generates a
password and prints that too. Unlike the store API, the script **replaces** an existing
credential with the same key.

## Storage

Two settings decide where credentials are kept and how they are named:

| | Public (`CREDENTIALS_ENCRYPTED=false`) | Password-protected (`CREDENTIALS_ENCRYPTED=true`) |
|---|---|---|
| Folder (`CREDENTIAL_STORE=file`) | `$CREDENTIALS_DIR/<key>.json` | `$CREDENTIALS_DIR/<key>.enc.json` |
| S3 (`CREDENTIAL_STORE=s3`) | `s3://$S3_BUCKET/$S3_PREFIX<key>.json` | `s3://$S3_BUCKET/$S3_PREFIX<key>.enc.json` |
| Public URL (`CREDENTIAL_STORE=http`) | `$CREDENTIALS_URL<key>.json` | `$CREDENTIALS_URL<key>.enc.json` |

`<key>` is the last part of the credential's link. A public `.json` file contains the
credential JSON or a JWT.

### S3

```bash
CREDENTIAL_STORE=s3
S3_BUCKET=my-credentials
S3_PREFIX=credentials/      # optional: a folder inside the bucket
AWS_REGION=us-east-1
```

The viewer gets AWS access the standard way: an IAM role attached to the server or container
(recommended), `AWS_PROFILE`, or `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.

Give the viewer only the permissions it needs. Replace `my-credentials` and `credentials/` with
your bucket and prefix:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadCredentials",
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::my-credentials/credentials/*"
    },
    {
      "Sid": "ReportMissingCredentialsAsNotFound",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::my-credentials",
      "Condition": { "StringLike": { "s3:prefix": "credentials/*" } }
    }
  ]
}
```

Without `s3:ListBucket`, S3 reports a missing credential as "access denied", and visitors see
an error page instead of "Credential not found".

**Only if you use the store API**, also allow `s3:PutObject` on the same resource as
`s3:GetObject`. Leave it out otherwise, so that the viewer cannot change stored credentials.
The encrypt script needs `s3:PutObject` too, but run it with your own AWS access rather than
the viewer's.

Keep the bucket private: turn on S3 Block Public Access. Visitors reach credentials through
the viewer, not the bucket.

For S3-compatible services (MinIO, Cloudflare R2), also set `S3_ENDPOINT` and, usually,
`S3_FORCE_PATH_STYLE=true`.

### Public bucket or static host

The quickest setup: put the encrypted credential files somewhere anyone can download them,
and tell the viewer where that is. The viewer fetches them with ordinary web requests, so it
needs no AWS access or other credentials. Any host that serves files over HTTPS works: a public
S3 bucket, CloudFront, Google Cloud Storage, Azure Blob Storage, or a static web host.

```bash
CREDENTIAL_STORE=http
CREDENTIALS_ENCRYPTED=true
CREDENTIALS_URL=https://s3.us-east-1.amazonaws.com/my-credentials/credentials/
```

The viewer then reads `my-key` from `${CREDENTIALS_URL}my-key.enc.json`. `CREDENTIALS_URL`
must start with `https://`.

#### Private or public: which to choose

| | Private S3 bucket (`s3`) | Public bucket or host (`http`) |
|---|---|---|
| Setup | Bucket, plus AWS access for the viewer | Bucket or host only |
| Who can download the encrypted files | Only the viewer | **Anyone who knows or guesses a file's address** |
| Password guessing | Only through the viewer, one attempt per request, so rate limiting works | Offline, as fast as the attacker's hardware allows, so rate limiting does not help |
| Passwords you can safely use | Anything reasonable | **Long, random passwords only**, such as the ones the encrypt script generates |
| Store API | Available | Not available. Upload files yourself |

Each guess costs an attacker one scrypt derivation, which is deliberately slow. Even so, short
or human-chosen passwords (`test`, `summer2026`, a date of birth) will be found quickly by
anyone who downloads the file. Use generated passwords of at least 16 random characters.

**Do not use a public URL with `CREDENTIALS_ENCRYPTED=false`** unless every credential is
meant to be public: the files would be readable by anyone, without the viewer.

#### Setting up a public S3 bucket

1. Create a bucket, and turn off **Block public access** for bucket policies only.
2. Add a bucket policy that lets anyone read files under your prefix, and nothing else. Replace
   `my-credentials` and `credentials/`:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "PublicReadCredentials",
         "Effect": "Allow",
         "Principal": "*",
         "Action": "s3:GetObject",
         "Resource": "arn:aws:s3:::my-credentials/credentials/*"
       }
     ]
   }
   ```

   **Do not allow `s3:ListBucket` publicly.** It would let anyone download the list of every
   credential in the bucket. Without it, S3 answers "access denied" for a missing file, which
   the viewer treats as "not found". (If every credential shows as not found, check
   `CREDENTIALS_URL`. The viewer's log mentions the 403s.)

3. Set `CREDENTIALS_URL` to `https://s3.<region>.amazonaws.com/<bucket>/<prefix>/`. This form
   works for every bucket name, including names that contain dots.

4. Encrypt and upload credentials:

   ```bash
   node --env-file=.env scripts/encrypt-credential.mjs credential.json my-key
   aws s3 cp upload/ s3://my-credentials/credentials/ --recursive --content-type application/json
   ```

   The script prints a generated password and the links. Delete the local `upload/` folder
   once the files are uploaded.

On other hosts, the equivalent rules apply: files must be publicly readable by their exact
address, and directory listing must be off.

## Moving from Truvera-hosted credentials

If Truvera has been storing your password-protected credentials, the viewer can serve them
from your own storage, with the passwords your holders already have. Nothing needs to be
decrypted or re-encrypted, and you do not need to know the passwords.

### What you receive

Dock provides an export of your credentials, still encrypted, in folders named after the
address they were issued under:

```
creds.truvera.io/
  c23cf59e9c3202f55215647dc04fd4ae7d7231814e377a1aff54902c25535b76
  ...
creds.dock.io/
  ...
```

Each file name is a fingerprint (SHA-256 hash) of the credential's original address, so the
names do not match the links. The viewer works out which file belongs to which link. **Keep
the folder structure and file names exactly as delivered.**

### Set it up

1. **Choose private storage:** a private S3 bucket (recommended) or a folder on the server.
   **Do not put these files in a public bucket or on a public web host.** Truvera's encryption
   is much weaker than the viewer's own (see [Security](#security-of-moved-credentials)), so
   the files must only be reachable through the viewer, where password attempts can be
   rate-limited.

2. **Copy the export in**, keeping its folders. For S3:

   ```bash
   aws s3 cp truvera-export/ s3://my-credentials/credentials/ --recursive
   ```

   For a folder, copy the export's folders into `CREDENTIALS_DIR`.

3. **Add these settings**, alongside the usual ones for your storage
   ([S3](#s3) or folder):

   ```bash
   CREDENTIALS_ENCRYPTED=true
   LEGACY_CREDENTIAL_BASE_URIS=https://creds.truvera.io,https://creds.dock.io
   ```

   List one address for each top-level folder in your export: a folder named
   `creds.truvera.io` means `https://creds.truvera.io`. Testnet exports use
   `https://creds-testnet.truvera.io`.

4. **Restart the viewer and test** with a credential whose password you know (see below).

### What changes for holders

- **The address changes, nothing else does.** A credential that was at
  `https://creds.truvera.io/0060dffd…` is now at `https://<your viewer>/0060dffd…`: the part
  after the last `/` stays the same.
- **Passwords stay the same.** Old share links that include the password (`?p=...` or
  `?password=...`) also work once the start of the address is changed.
- The credential's ID inside the credential itself still refers to the Truvera address. That is
  expected: the ID is part of the signed credential and cannot be changed.

New credentials you add through the [store API](#option-a-store-api) or the
[encrypt script](#option-b-write-to-storage-directly) use the viewer's own, stronger format.
Both formats can be stored side by side in the same bucket or folder.

### Security of moved credentials

Truvera encrypted credentials with a fast hash of the password (MD5) and a fixed nonce. Anyone
who obtains a file can test hundreds of thousands of passwords per second on an ordinary
computer, and short passwords will be found quickly. That is why:

- the files must stay in private storage, readable only by the viewer;
- password attempts must be rate-limited at your proxy (see the
  [production checklist](#production-checklist)).

For the strongest protection, reissue important credentials over time through the viewer's
own format, with new, generated passwords.

## How passwords work

Passwords are used only in password-protected mode, and **the viewer never stores passwords,
or anything derived from them**:

- Each credential is encrypted with its own password (scrypt and AES-256-GCM) before it is
  saved.
- When someone enters a password, the viewer tries to decrypt the credential with it. If
  decryption fails, the password was wrong, and the form asks again.

What this means for you:

- Stored credentials are unreadable without their passwords, even to someone with full
  access to your storage.
- **A lost password cannot be recovered or reset.** Keep the original credential (in your
  issuing system) so that you can store it again with a new password and link.
- Each password attempt uses noticeable CPU and memory (roughly 50–100 ms and 32 MB). This
  slows down guessing, but it also means a flood of attempts can load the server. Rate
  limiting at your proxy is important.
- The viewer asks for a password before checking whether a credential exists, so nobody
  without a password can tell which links are real.

Passwords reach the viewer only through its password form, sent in the body of an HTTPS
request. A share link (`#p=` followed by the password, base64url-encoded) works by filling in
and submitting that form for the visitor. The password is removed from the address bar before
the form is submitted.

Links in the older form `?p=<base64 password>` still work. Avoid creating them: unlike `#p=`,
the password is sent as part of the address, so it ends up in server and proxy logs. Programs
fetching JSON can send the password in the request body instead: `POST` with a `p` field.

## The "Verified" badge

**The viewer does not check credentials' cryptographic signatures.** By default it shows no
badge.

Setting `SHOW_VERIFIED_BADGE=true` shows a green "Verified" badge on **every** credential the
viewer serves. Turn it on only if everything in your storage was issued or checked by you, for
example because only your own issuing system can add credentials. Set `VERIFIED_TOOLTIP` to
explain what "verified" means for you.

To show a badge based on a real check, replace `verifier` in [src/adapters.js](src/adapters.js):

```js
export const verifier = {
  async verify(credential) {
    return { verified: true };                 // green "Verified" badge
    // return { verified: false, error: '...' } // red "Invalid Credential" badge
    // return null                              // no badge
  },
};
```

## Settings reference

Settings are environment variables. In production, put them in `.env` (see
[example.env](example.env)) or your platform's settings.

| Setting | Default | Description |
|---|---|---|
| `SITE_URL` | `http://127.0.0.1:3001` | Your public address, used in the links the store API and encrypt script return, and as the default `CREDENTIAL_BASE_URI`. **Set this in production.** |
| `CREDENTIAL_BASE_URI` | `SITE_URL` | The start of credential IDs. A request for `/<key>` looks up `${CREDENTIAL_BASE_URI}/<key>`. |
| `CREDENTIALS_ENCRYPTED` | `false` | `true` for password-protected credentials. |
| `CREDENTIAL_STORE` | `file` | `file`, `s3` or `http`. |
| `CREDENTIALS_DIR` | `./data/credentials` | Folder storage location. |
| `CREDENTIALS_URL` | | Public address of the credential files, for `http`. Must start with `https://`. |
| `LEGACY_CREDENTIAL_BASE_URIS` | | Serve credentials exported from Truvera. The addresses they were issued under, comma-separated. See [Moving from Truvera-hosted credentials](#moving-from-truvera-hosted-credentials). |
| `S3_BUCKET` | | S3 bucket name. Required for S3. |
| `S3_PREFIX` | | Folder inside the bucket, for example `credentials/`. |
| `S3_ENDPOINT` | | Only for S3-compatible services. |
| `S3_FORCE_PATH_STYLE` | `false` | Only for S3-compatible services that need it. |
| `AWS_REGION`, `AWS_PROFILE`, ... | | Standard AWS settings. See [S3](#s3). |
| `STORE_API_TOKENS` | | Turns on the [store API](#option-a-store-api). Format: `name:token,name:token`. **Secret.** |
| `SHOW_VERIFIED_BADGE` | `false` | See [The "Verified" badge](#the-verified-badge). |
| `VERIFIED_TOOLTIP` | | Text shown when hovering over the badge. |
| `PAGE_TITLE` | `Verifiable Credential` | Browser tab title. |
| `BRAND_LOGO_URL` | | Logo shown under the credential (`https:` or `data:image` URL). |
| `CACHE_SECONDS` | `0` | Lets proxies and browsers cache public credentials for this many seconds. Password-protected credentials are never cached publicly. |
| `ALLOW_INLINE_CREDENTIALS` | `false` | **Leave off.** See [Security notes](#security-notes). |

## Security notes

- **HTTPS is required in production.** Passwords, share links and API tokens are all sent with
  requests.
- **Share links contain the password.** Anyone who has a `shareUrl` can open the credential, so
  treat it like the password itself. The password is after the `#`, which browsers never send
  to the server, so it stays out of server and proxy logs, and the viewer removes it from the
  address bar on arrival. Use the plain `url` and send the password separately when that
  matters. (Older `?p=` links do put the password in logs; see
  [How passwords work](#how-passwords-work).)
- **Rate-limit password attempts** at your proxy or firewall. The viewer does not limit them
  itself.
- **API tokens are like passwords.** Keep them in a secrets manager, give each system its own,
  and remove any token that may have leaked. Anyone with a token can add credentials, which
  then appear on your domain.
- **Inline credentials** (`ALLOW_INLINE_CREDENTIALS=true`) let anyone display any content on
  your domain, including a "Verified" badge, by putting it in the link. Leave this off unless
  you have a specific need.
- **Caching:** responses are not cached unless `CACHE_SECONDS` is set, and password-protected
  responses are never cached publicly.
- Everything taken from the credential that the viewer adds to the page (issuer name, DID,
  logo) is HTML-escaped, and image URLs must be `https:` or inline `data:` images. prettyvc
  passes template output through `sanitize-html`.

## Customizing

These need JavaScript knowledge.

**Other storage.** Write a source object with `read(name)` (return the stored text, or `null`
if there is none) and `write(name, body, { overwrite })` (throw `AlreadyExistsError` from
[src/errors.js](src/errors.js) when `overwrite` is `false` and the name exists). Then use it in
[src/adapters.js](src/adapters.js). Password handling stays the same.
[file-source.js](src/stores/file-source.js) and [s3-source.js](src/stores/s3-source.js) are
examples.

```js
export const credentialStore = createCredentialStore({ source: mySource, encrypted: true });
```

The store API uses `createSourceFromConfig` in
[pages/api/credentials.js](pages/api/credentials.js); change it there too.

**A different password model.** Replace `credentialStore` in
[src/adapters.js](src/adapters.js) entirely. It is one async function:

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

**How a request is served:**

```
GET /<key>                         id = ${CREDENTIAL_BASE_URI}/<key>
  -> credentialStore.get(id, { password })
  -> Accept: text/html ?  render page (+ verifier.verify(credential) for the badge)
                       :  credential JSON
```

## Development

```bash
npm test        # vitest with coverage
npm run lint
npm run build
```

## License

[MIT](LICENSE)
