import { createHandler } from '../src/handler.js';
import { createCredentialStore } from '../src/stores/credential-store.js';
import { encryptCredential } from '../src/stores/envelope.js';
import { alwaysVerified, noBadge } from '../src/verifiers.js';
import { credential, createMemorySource, mockReq, mockRes, testConfig } from './helpers.js';

const plain = createCredentialStore({
  source: createMemorySource({ 'abc.json': JSON.stringify(credential) }),
});
const locked = createCredentialStore({
  source: createMemorySource({
    'locked.enc.json': JSON.stringify(await encryptCredential(credential, 'hunter22')),
  }),
  encrypted: true,
});
const store = {
  get: (id, opts) => (id.endsWith('/locked') ? locked : plain).get(id, opts),
};

async function run(req, { config = testConfig(), verifier = noBadge, s = store } = {}) {
  const res = mockRes();
  await createHandler({ store: s, verifier, config })(req, res);
  return res;
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

describe('handler', () => {
  it('rejects methods other than GET and POST', async () => {
    const res = await run(mockReq({ path: 'abc', method: 'DELETE' }));
    expect(res.statusCode).toBe(405);
  });

  it('returns 400 when no credential ID is given', async () => {
    const res = await run(mockReq());
    expect(res.statusCode).toBe(400);
  });

  it('returns credential JSON for non-HTML clients', async () => {
    const res = await run(mockReq({ path: 'abc' }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(credential);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('allows public caching only when configured and not password protected', async () => {
    const config = testConfig({ CACHE_SECONDS: '60' });
    const open = await run(mockReq({ path: 'abc' }), { config });
    expect(open.headers['cache-control']).toContain('public');
    const locked = await run(mockReq({ path: 'locked', query: { p: b64('hunter22') } }), {
      config,
    });
    expect(locked.headers['cache-control']).toBe('private, no-store');
  });

  it('renders HTML with the issuer and no badge by default', async () => {
    const res = await run(mockReq({ path: 'abc', html: true }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Example Issuer');
    expect(res.body).not.toContain('dock-verified');
  });

  it('shows the verified badge when the verifier says so', async () => {
    const res = await run(mockReq({ path: 'abc', html: true }), { verifier: alwaysVerified });
    expect(res.body).toContain('Verified');
    expect(res.body).toContain('dock-verified');
  });

  it('shows a generic failure when the verifier throws', async () => {
    const verifier = { verify: vi.fn().mockRejectedValue(new Error('<b>boom</b>')) };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await run(mockReq({ path: 'abc', html: true }), { verifier });
    expect(res.body).toContain('Invalid Credential');
    expect(res.body).toContain('Verification failed');
    expect(res.body).not.toContain('<b>boom</b>');
  });

  it('escapes verifier error text', async () => {
    const verifier = { verify: async () => ({ verified: false, error: '<img src=x onerror=1>' }) };
    const res = await run(mockReq({ path: 'abc', html: true }), { verifier });
    expect(res.body).not.toContain('<img src=x');
    expect(res.body).toContain('&lt;img src=x onerror=1&gt;');
  });

  it('returns 404 without echoing the requested ID', async () => {
    const res = await run(mockReq({ path: '<script>alert(1)</script>', html: true }));
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('<script>alert(1)');
  });

  it('hides store error details', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = { get: async () => Promise.reject(new Error('db password is xyz')) };
    const res = await run(mockReq({ path: 'abc' }), { s: failing });
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Unable to load credential' });
  });

  it('returns 422 for a malformed credential', async () => {
    const bad = { get: async () => ({ credential: 'not-a-jwt' }) };
    const res = await run(mockReq({ path: 'abc' }), { s: bad });
    expect(res.statusCode).toBe(422);
  });

  describe('passwords', () => {
    it('prompts for a password with an HTML form', async () => {
      const res = await run(mockReq({ path: 'locked', html: true }));
      expect(res.statusCode).toBe(401);
      expect(res.body).toContain('type="password"');
    });

    it('returns 401 JSON when no password is given', async () => {
      const res = await run(mockReq({ path: 'locked' }));
      expect(res.statusCode).toBe(401);
    });

    it('re-prompts on a wrong password', async () => {
      const res = await run(
        mockReq({ path: 'locked', html: true, method: 'POST', body: { p: 'nope' } })
      );
      expect(res.statusCode).toBe(401);
      expect(res.body).toContain('Invalid password');
    });

    it('accepts the password from a POSTed form', async () => {
      const res = await run(mockReq({ path: 'locked', method: 'POST', body: { p: 'hunter22' } }));
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual(credential);
    });

    it('accepts a base64 password in ?password=, as Truvera links used', async () => {
      const res = await run(mockReq({ path: 'locked', query: { password: b64('hunter22') } }));
      expect(res.statusCode).toBe(200);
    });

    it('accepts a base64 password in the query string', async () => {
      const res = await run(mockReq({ path: 'locked', query: { p: b64('hunter22') } }));
      expect(res.statusCode).toBe(200);
    });
  });

  describe('inline credentials', () => {
    const d = Buffer.from(JSON.stringify(credential)).toString('base64');

    it('are ignored unless enabled', async () => {
      const res = await run(mockReq({ query: { d } }));
      expect(res.statusCode).toBe(400);
    });

    it('render when enabled', async () => {
      const config = testConfig({ ALLOW_INLINE_CREDENTIALS: 'true' });
      const res = await run(mockReq({ query: { d } }), { config });
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual(credential);
    });

    it('cannot inject markup through the issuer logo or name', async () => {
      const config = testConfig({ ALLOW_INLINE_CREDENTIALS: 'true' });
      const evil = {
        ...credential,
        issuer: { id: 'did:x', name: '<script>x()</script>', logo: 'https://a" onerror="x()' },
      };
      const res = await run(mockReq({ html: true, method: 'POST', body: { d: evil } }), { config });
      expect(res.body).not.toContain('<script>x()');
      expect(res.body).not.toContain('" onerror="');
    });
  });
});

describe('asset links', () => {
  it('use paths rather than SITE_URL, so they load from any address', async () => {
    const config = testConfig({ SITE_URL: 'https://elsewhere.test' });
    const page = (
      await run(mockReq({ path: 'abc', html: true }), { config, verifier: alwaysVerified })
    ).body;
    const prompt = (await run(mockReq({ path: 'locked', html: true }), { config })).body;
    for (const html of [page, prompt]) {
      expect(html).not.toContain('elsewhere.test/styles');
      expect(html).toContain('href="/styles/globals.css"');
    }
    expect(page).toContain('src="/check.svg"');
    expect(prompt).toContain('src="/lock-icon.svg"');
  });
});

describe('QR code', () => {
  it('encodes the viewer address under SITE_URL, not the credential ID', async () => {
    const QRCode = (await import('qrcode')).default;
    const config = testConfig({ SITE_URL: 'https://viewer.example' });
    const html = (await run(mockReq({ path: 'abc', html: true }), { config })).body;
    const qr = (url) => QRCode.toDataURL(url, { type: 'png' });
    expect(html).toContain(await qr('https://viewer.example/abc'));
    expect(html).not.toContain(await qr(credential.id));
  });
});
