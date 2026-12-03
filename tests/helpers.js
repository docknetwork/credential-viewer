import { getConfig } from '../src/config.js';
import { AlreadyExistsError } from '../src/errors.js';

export function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

export function mockReq({ path, query = {}, body, html = false, method = 'GET' } = {}) {
  return {
    method,
    headers: html ? { accept: 'text/html,application/xhtml+xml' } : { accept: 'application/json' },
    query: path ? { path: [path], ...query } : query,
    body,
  };
}

export const testConfig = (env = {}) => getConfig({ SITE_URL: 'https://viewer.test', ...env });

export const credential = {
  '@context': ['https://www.w3.org/2018/credentials/v1'],
  id: 'https://viewer.test/abc',
  type: ['VerifiableCredential'],
  issuer: { id: 'did:example:issuer', name: 'Example Issuer' },
  issuanceDate: '2026-01-15T12:00:00.000Z',
  credentialSubject: { id: 'did:example:holder', name: 'Alex Example' },
};

// A credential store source backed by an object of { name: contents }.
export function createMemorySource(files = {}) {
  const objects = new Map(Object.entries(files));
  return {
    objects,
    read: async (name) => objects.get(name) ?? null,
    write: async (name, body, { overwrite = true } = {}) => {
      if (!overwrite && objects.has(name)) {
        throw new AlreadyExistsError();
      }
      objects.set(name, body);
      return name;
    },
  };
}
