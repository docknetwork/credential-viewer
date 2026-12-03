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
    credentialsDir: env.CREDENTIALS_DIR || '',
    // Example stores: 'file' (plaintext) or 'encrypted-file' (password decrypts the credential)
    credentialStore: env.CREDENTIAL_STORE || 'file',
  };
}
