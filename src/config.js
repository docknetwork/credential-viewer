function parseBaseUris(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
    .map((uri) => {
      let url;
      try {
        url = new URL(uri);
      } catch (e) {
        url = null;
      }
      if (!url || !/^https?:$/.test(url.protocol)) {
        throw new Error(`LEGACY_CREDENTIAL_BASE_URIS: "${uri}" is not an http(s) URL`);
      }
      return uri;
    });
}

// All runtime configuration comes from environment variables, read on each call so that
// tests (and long-lived processes reloading env) see current values. See example.env.
export function getConfig(env = process.env) {
  const siteUrl = (env.SITE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
  return {
    siteUrl,
    // Credential IDs are `${credentialBaseUri}/${key}`. A request to `/<key>` resolves to that ID.
    credentialBaseUri: (env.CREDENTIAL_BASE_URI || siteUrl).replace(/\/$/, ''),
    // Rendering a credential passed in the request (?d=base64 or POST body `d`) lets anyone
    // render arbitrary content on your domain. Off unless explicitly enabled.
    allowInlineCredentials: env.ALLOW_INLINE_CREDENTIALS === 'true',
    // 0 disables shared caching. Password-protected responses are never cached publicly.
    cacheSeconds: Math.max(0, parseInt(env.CACHE_SECONDS || '0', 10) || 0),
    pageTitle: env.PAGE_TITLE || 'Verifiable Credential',
    brandLogoUrl: env.BRAND_LOGO_URL || '',
    showVerifiedBadge: env.SHOW_VERIFIED_BADGE === 'true',
    verifiedTooltip:
      env.VERIFIED_TOOLTIP || 'This credential has been verified by the issuing organization.',
    // Where credentials live: 'file' (CREDENTIALS_DIR), 's3' (S3_BUCKET + S3_PREFIX, read with
    // AWS credentials) or 'http' (public URLs under CREDENTIALS_URL, read-only)
    credentialStore: env.CREDENTIAL_STORE || 'file',
    // true: credentials are stored encrypted and the viewer's password decrypts them
    encryptedCredentials: env.CREDENTIALS_ENCRYPTED === 'true',
    credentialsDir: env.CREDENTIALS_DIR || '',
    credentialsUrl: env.CREDENTIALS_URL || '',
    // Credentials exported from Truvera: the base URIs their IDs were issued under, for example
    // https://creds.truvera.io,https://creds.dock.io. Empty: off.
    legacyCredentialBaseUris: parseBaseUris(env.LEGACY_CREDENTIAL_BASE_URIS),
    // Store API (POST /api/credentials). Off unless set. Format: name:token,name:token
    // Parsed and validated by store-handler.js.
    storeApiTokens: env.STORE_API_TOKENS || '',
    s3: {
      bucket: env.S3_BUCKET || '',
      prefix: env.S3_PREFIX || '',
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    },
  };
}
