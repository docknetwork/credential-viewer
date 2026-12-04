import http from 'http';
import { getConfig } from '../src/config.js';
import { createStoreHandler } from '../src/store-handler.js';
import { createCredentialStore, createSourceFromConfig } from '../src/stores/credential-store.js';
import { encryptCredential } from '../src/stores/envelope.js';
import { createHttpSource } from '../src/stores/http-source.js';
import { credential, testConfig } from './helpers.js';

function fakeFetch(responses) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, opts });
    const r = responses[url] ?? { status: 404, body: '' };
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => r.body };
  };
  return { fetch, calls };
}

describe('http source', () => {
  it('requires an https base URL (http only for localhost)', () => {
    expect(() => createHttpSource({})).toThrow(/CREDENTIALS_URL is required/);
    expect(() => createHttpSource({ baseUrl: 'not a url' })).toThrow(/not a valid URL/);
    expect(() => createHttpSource({ baseUrl: 'http://example.com/c/' })).toThrow(/https/);
    expect(() => createHttpSource({ baseUrl: 'ftp://example.com/' })).toThrow(/https/);
    expect(() => createHttpSource({ baseUrl: 'http://127.0.0.1:9000/c' })).not.toThrow();
    expect(() => createHttpSource({ baseUrl: 'http://localhost/c' })).not.toThrow();
  });

  it('fetches objects under the base URL, with or without a trailing slash', async () => {
    for (const baseUrl of ['https://cdn.test/creds', 'https://cdn.test/creds/']) {
      const { fetch, calls } = fakeFetch({
        'https://cdn.test/creds/abc.json': { status: 200, body: '{"a":1}' },
      });
      const source = createHttpSource({ baseUrl, fetch });
      expect(await source.read('abc.json')).toBe('{"a":1}');
      expect(calls[0].opts.redirect).toBe('error');
      expect(calls[0].opts.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('treats 404 and 403 as not found, and warns on 403', async () => {
    const { fetch } = fakeFetch({ 'https://cdn.test/denied.json': { status: 403, body: '' } });
    const source = createHttpSource({ baseUrl: 'https://cdn.test/', fetch });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await source.read('missing.json')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(await source.read('denied.json')).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('403'));
    warn.mockRestore();
  });

  it('surfaces other errors', async () => {
    const { fetch } = fakeFetch({ 'https://cdn.test/a.json': { status: 500, body: '' } });
    const source = createHttpSource({ baseUrl: 'https://cdn.test/', fetch });
    await expect(source.read('a.json')).rejects.toThrow(/returned 500/);
  });

  it('is read-only', () => {
    expect(createHttpSource({ baseUrl: 'https://cdn.test/' }).write).toBeUndefined();
  });

  it('serves encrypted credentials from a real HTTP server', async () => {
    const envelope = JSON.stringify(await encryptCredential(credential, 'pw-123456'));
    const server = http.createServer((req, res) => {
      if (req.url === '/bucket/creds/abc.enc.json') {
        res.setHeader('content-type', 'application/json');
        res.end(envelope);
      } else {
        res.statusCode = 403;
        res.end('<Error><Code>AccessDenied</Code></Error>');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { port } = server.address();
      const source = createSourceFromConfig(
        getConfig({
          CREDENTIAL_STORE: 'http',
          CREDENTIALS_URL: `http://127.0.0.1:${port}/bucket/creds/`,
        })
      );
      const store = createCredentialStore({ source, encrypted: true });
      expect(await store.get('https://viewer.test/abc', { password: 'pw-123456' })).toEqual({
        credential,
      });
      await expect(
        store.get('https://viewer.test/abc', { password: 'wrong' })
      ).rejects.toMatchObject({
        code: 'INVALID_PASSWORD',
      });
      expect(await store.get('https://viewer.test/missing', { password: 'x' })).toBeNull();
    } finally {
      warn.mockRestore();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('store API with a read-only store', () => {
  it('refuses to start', () => {
    const config = testConfig({
      CREDENTIAL_STORE: 'http',
      CREDENTIALS_URL: 'https://cdn.test/',
      CREDENTIALS_ENCRYPTED: 'true',
      STORE_API_TOKENS: `a:${'x'.repeat(40)}`,
    });
    expect(() => createStoreHandler({ source: createSourceFromConfig(config), config })).toThrow(
      /read-only/
    );
  });
});
