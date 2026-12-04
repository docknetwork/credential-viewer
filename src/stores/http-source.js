// Read-only source that fetches each object from `${baseUrl}${name}` over HTTPS.
//
// For credentials published at public URLs: a public S3 bucket, CloudFront, Google Cloud
// Storage, Azure Blob Storage, or any static web host. No credentials or SDKs are needed.
//
// Anyone can download objects published this way, so use it with CREDENTIALS_ENCRYPTED=true
// unless the credentials are meant to be public anyway, and turn off directory listing so the
// list of keys cannot be downloaded.
//
// 404 and 403 both mean "not found": public S3 buckets answer 403 for missing keys when
// anonymous listing is off (as it should be). A wrong base URL therefore looks like "not
// found" everywhere, so a warning is logged for 403s.

const DEFAULT_TIMEOUT_MS = 10_000;

export function createHttpSource({
  baseUrl,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetch = globalThis.fetch,
}) {
  if (!baseUrl) {
    throw new Error('CREDENTIALS_URL is required for the http credential store');
  }
  let url;
  try {
    url = new URL(baseUrl);
  } catch (e) {
    throw new Error(`CREDENTIALS_URL is not a valid URL: ${baseUrl}`, { cause: e });
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('CREDENTIALS_URL must start with https:// (http:// is allowed for localhost)');
  }
  const base = url.href.endsWith('/') ? url.href : `${url.href}/`;

  return {
    async read(name) {
      const target = base + name.split('/').map(encodeURIComponent).join('/');
      const res = await fetch(target, {
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json, text/plain, */*' },
      });
      if (res.status === 404 || res.status === 403) {
        if (res.status === 403) {
          console.warn(
            `Credential store: ${target} returned 403 (treated as not found). If every credential ` +
              'is "not found", check CREDENTIALS_URL and that the files are publicly readable.'
          );
        }
        return null;
      }
      if (!res.ok) {
        throw new Error(`Credential store: ${target} returned ${res.status}`);
      }
      return res.text();
    },
    // No write(): files are published by uploading them to the host.
  };
}
