import { createStoreHandler, parseApiTokens } from '../src/store-handler.js';
import { createCredentialStore } from '../src/stores/credential-store.js';
import { credential, createMemorySource, mockRes, testConfig } from './helpers.js';

const TOKEN_A = 'a'.repeat(40);
const TOKEN_B = 'b'.repeat(40);
const env = {
  STORE_API_TOKENS: `issuer-a:${TOKEN_A}, issuer-b:${TOKEN_B}`,
  CREDENTIALS_ENCRYPTED: 'true',
};

function setup(overrides = {}) {
  const source = createMemorySource();
  const config = testConfig({ ...env, ...overrides });
  const handler = createStoreHandler({ source, config });
  const viewerStore = createCredentialStore({ source, encrypted: true });
  async function post(body, { token = TOKEN_A, method = 'POST' } = {}) {
    const res = mockRes();
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    await handler({ method, headers, body }, res);
    return res;
  }
  return { source, post, viewerStore };
}

describe('parseApiTokens', () => {
  it('parses named tokens', () => {
    expect(parseApiTokens(env.STORE_API_TOKENS)).toEqual([
      { name: 'issuer-a', token: TOKEN_A },
      { name: 'issuer-b', token: TOKEN_B },
    ]);
    expect(parseApiTokens('')).toEqual([]);
  });

  it('rejects malformed, short and duplicate entries', () => {
    expect(() => parseApiTokens(TOKEN_A)).toThrow(/name:token/);
    expect(() => parseApiTokens(`bad name:${TOKEN_A}`)).toThrow(/name:token/);
    expect(() => parseApiTokens('a:short')).toThrow(/shorter than 32/);
    expect(() => parseApiTokens(`a:${TOKEN_A},a:${TOKEN_B}`)).toThrow(/only once/);
  });
});

describe('store API', () => {
  it('is off (404) when no tokens are configured', async () => {
    const { post } = setup({ STORE_API_TOKENS: '' });
    expect((await post({ credential })).statusCode).toBe(404);
  });

  it('refuses to start when credentials are not stored encrypted', () => {
    expect(() =>
      createStoreHandler({
        source: createMemorySource(),
        config: testConfig({ ...env, CREDENTIALS_ENCRYPTED: 'false' }),
      })
    ).toThrow(/CREDENTIALS_ENCRYPTED/);
  });

  it('accepts only POST', async () => {
    const { post } = setup();
    const res = await post({ credential }, { method: 'GET' });
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe('POST');
  });

  it('rejects missing and wrong tokens', async () => {
    const { post } = setup();
    expect((await post({ credential }, { token: null })).statusCode).toBe(401);
    const res = await post({ credential }, { token: 'c'.repeat(40) });
    expect(res.statusCode).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer');
  });

  it('stores an encrypted credential with a generated key and password', async () => {
    const { post, source, viewerStore } = setup();
    const res = await post({ credential });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('private, no-store');

    const { key, id, url, shareUrl, password } = res.body;
    expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(password.length).toBeGreaterThanOrEqual(24);
    expect(id).toBe(`https://viewer.test/${key}`);
    expect(url).toBe(`https://viewer.test/${key}`);
    const link = new URL(shareUrl);
    expect(link.search).toBe('');
    expect(Buffer.from(link.hash.replace(/^#p=/, ''), 'base64url').toString('utf8')).toBe(password);

    const stored = source.objects.get(`${key}.enc.json`);
    expect(stored).not.toContain('Example Issuer');
    expect(await viewerStore.get(id, { password })).toEqual({ credential });
  });

  it('uses a caller-chosen key and password, and does not echo the password', async () => {
    const { post, viewerStore } = setup();
    const res = await post(
      { credential, key: 'cert-123', password: 'long enough' },
      { token: TOKEN_B }
    );
    expect(res.statusCode).toBe(201);
    expect(res.body.key).toBe('cert-123');
    expect(res.body).not.toHaveProperty('password');
    expect(await viewerStore.get('x/cert-123', { password: 'long enough' })).toEqual({
      credential,
    });
  });

  it('never overwrites an existing key', async () => {
    const { post, viewerStore } = setup();
    await post({ credential, key: 'k', password: 'first-password' });
    const res = await post({
      credential: { ...credential, id: 'other' },
      key: 'k',
      password: 'second-password',
    });
    expect(res.statusCode).toBe(409);
    expect(await viewerStore.get('x/k', { password: 'first-password' })).toEqual({ credential });
  });

  it('stores a JWT credential', async () => {
    const payload = Buffer.from(
      JSON.stringify({ vc: { type: ['VerifiableCredential'] } })
    ).toString('base64url');
    const jwt = `e30.${payload}.sig`;
    const { post, viewerStore } = setup();
    const res = await post({ credential: jwt });
    expect(res.statusCode).toBe(201);
    expect(await viewerStore.get(res.body.id, { password: res.body.password })).toEqual({
      credential: jwt,
    });
  });

  it('validates the request body', async () => {
    const { post } = setup();
    expect((await post('not json')).statusCode).toBe(400);
    expect((await post([credential])).statusCode).toBe(400);
    expect((await post({})).statusCode).toBe(422);
    expect((await post({ credential: { name: 'no type' } })).statusCode).toBe(422);
    expect((await post({ credential: 'not-a-jwt' })).statusCode).toBe(422);
    expect((await post({ credential, password: 'short' })).statusCode).toBe(400);
    expect((await post({ credential, password: 12345678 })).statusCode).toBe(400);
    expect((await post({ credential, key: '../etc' })).statusCode).toBe(400);
  });

  it('returns 500 without details when the store fails', async () => {
    const source = { write: async () => Promise.reject(new Error('s3 secret detail')) };
    const handler = createStoreHandler({ source, config: testConfig(env) });
    const res = mockRes();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await handler(
      { method: 'POST', headers: { authorization: `Bearer ${TOKEN_A}` }, body: { credential } },
      res
    );
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
