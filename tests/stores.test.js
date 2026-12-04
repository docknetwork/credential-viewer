import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import os from 'os';
import path from 'path';
import { getConfig } from '../src/config.js';
import {
  createCredentialStore,
  createSourceFromConfig,
  keyFromId,
} from '../src/stores/credential-store.js';
import { encryptCredential } from '../src/stores/envelope.js';
import { createFileSource } from '../src/stores/file-source.js';
import { createS3Source } from '../src/stores/s3-source.js';
import { credential, createMemorySource } from './helpers.js';

describe('keyFromId', () => {
  it('uses the last path segment and rejects unsafe keys', () => {
    expect(keyFromId('https://viewer.test/abc')).toBe('abc');
    expect(keyFromId('https://viewer.test/abc/')).toBe('abc');
    expect(keyFromId('https://viewer.test/..')).toBeNull();
    expect(keyFromId('')).toBeNull();
    expect(keyFromId(undefined)).toBeNull();
  });
});

describe('plaintext credential store', () => {
  it('reads a JSON credential', async () => {
    const source = createMemorySource({ 'abc.json': JSON.stringify(credential) });
    const store = createCredentialStore({ source });
    expect(await store.get('https://viewer.test/abc')).toEqual({ credential });
  });

  it('returns a JWT credential as a string', async () => {
    const store = createCredentialStore({ source: createMemorySource({ 'jwt.json': 'a.b.c\n' }) });
    expect(await store.get('https://viewer.test/jwt')).toEqual({ credential: 'a.b.c' });
  });

  it('returns null for missing objects and unsafe keys without reading them', async () => {
    const source = createMemorySource();
    const read = vi.spyOn(source, 'read');
    const store = createCredentialStore({ source });
    expect(await store.get('https://viewer.test/missing')).toBeNull();
    expect(await store.get('https://viewer.test/..')).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('encrypted credential store', () => {
  async function storeWith(key, password) {
    const envelope = await encryptCredential(credential, password);
    const source = createMemorySource({ [`${key}.enc.json`]: JSON.stringify(envelope) });
    return { envelope, source, store: createCredentialStore({ source, encrypted: true }) };
  }

  it('decrypts with the right password', async () => {
    const { store } = await storeWith('abc', 'correct horse');
    expect(await store.get('https://viewer.test/abc', { password: 'correct horse' })).toEqual({
      credential,
    });
  });

  it('stores neither the plaintext nor the password', async () => {
    const { envelope } = await storeWith('abc', 'correct horse');
    const stored = JSON.stringify(envelope);
    expect(stored).not.toContain('Example Issuer');
    expect(stored).not.toContain('correct horse');
  });

  it('uses a fresh salt and IV for every encryption', async () => {
    const a = await encryptCredential(credential, 'pw');
    const b = await encryptCredential(credential, 'pw');
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects a wrong password', async () => {
    const { store } = await storeWith('abc', 'right');
    await expect(store.get('https://viewer.test/abc', { password: 'wrong' })).rejects.toMatchObject(
      {
        code: 'INVALID_PASSWORD',
      }
    );
  });

  it('asks for a password before reading the source', async () => {
    const { source, store } = await storeWith('abc', 'pw');
    const read = vi.spyOn(source, 'read');
    await expect(store.get('https://viewer.test/missing')).rejects.toMatchObject({
      code: 'PASSWORD_REQUIRED',
    });
    expect(read).not.toHaveBeenCalled();
    expect(await store.get('https://viewer.test/missing', { password: 'x' })).toBeNull();
  });
});

describe('file source', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'cv-'));
    return () => rmSync(dir, { recursive: true, force: true });
  });

  it('reads and writes files in its directory', async () => {
    const source = createFileSource({ dir });
    expect(await source.write('a.json', '{}')).toBe(path.join(dir, 'a.json'));
    expect(await source.read('a.json')).toBe('{}');
    expect(await source.read('missing.json')).toBeNull();
  });

  it('serves the bundled demo credentials', async () => {
    const source = createSourceFromConfig(getConfig({}));
    const store = createCredentialStore({ source });
    expect((await store.get('https://viewer.test/demo')).credential).toBeTruthy();
    const locked = createCredentialStore({ source, encrypted: true });
    expect(
      (await locked.get('https://viewer.test/demo-locked', { password: 's3cret-pass' })).credential
    ).toBeTruthy();
  });

  it('refuses to overwrite when asked', async () => {
    const source = createFileSource({ dir });
    await source.write('a.json', 'first', { overwrite: false });
    await expect(source.write('a.json', 'second', { overwrite: false })).rejects.toMatchObject({
      code: 'ALREADY_EXISTS',
    });
    expect(await source.read('a.json')).toBe('first');
    await source.write('a.json', 'third');
    expect(await source.read('a.json')).toBe('third');
  });

  it('surfaces read errors other than a missing file', async () => {
    writeFileSync(path.join(dir, 'x'), '');
    const source = createFileSource({ dir: path.join(dir, 'x') });
    await expect(source.read('a.json')).rejects.toMatchObject({ code: 'ENOTDIR' });
  });
});

describe('s3 source', () => {
  function fakeClient(objects = {}) {
    return {
      sent: [],
      async send(command) {
        this.sent.push(command);
        const { Key, Body } = command.input;
        if (command instanceof PutObjectCommand) {
          if (command.input.IfNoneMatch === '*' && Key in objects) {
            throw Object.assign(new Error('exists'), { $metadata: { httpStatusCode: 412 } });
          }
          objects[Key] = Body;
          return {};
        }
        if (command instanceof GetObjectCommand) {
          if (!(Key in objects)) {
            throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
          }
          return { Body: { transformToString: async () => objects[Key] } };
        }
        throw new Error('unexpected command');
      },
    };
  }

  it('requires a bucket', () => {
    expect(() => createS3Source({})).toThrow(/S3_BUCKET/);
    expect(() => createSourceFromConfig(getConfig({ CREDENTIAL_STORE: 's3' }))).toThrow(
      /S3_BUCKET/
    );
  });

  it('reads objects under the prefix', async () => {
    const client = fakeClient({ 'creds/abc.json': JSON.stringify(credential) });
    const source = createS3Source({ bucket: 'b', prefix: 'creds', client });
    const store = createCredentialStore({ source });
    expect(await store.get('https://viewer.test/abc')).toEqual({ credential });
    expect(client.sent[0].input).toEqual({ Bucket: 'b', Key: 'creds/abc.json' });
  });

  it('returns null for missing objects', async () => {
    const source = createS3Source({ bucket: 'b', client: fakeClient() });
    expect(await source.read('missing.json')).toBeNull();
  });

  it('treats a 404 status as missing and surfaces other errors', async () => {
    const failing = (err) => ({ send: async () => Promise.reject(err) });
    const notFound = Object.assign(new Error('nf'), { $metadata: { httpStatusCode: 404 } });
    const denied = Object.assign(new Error('denied'), { name: 'AccessDenied' });
    expect(await createS3Source({ bucket: 'b', client: failing(notFound) }).read('a')).toBeNull();
    await expect(createS3Source({ bucket: 'b', client: failing(denied) }).read('a')).rejects.toBe(
      denied
    );
  });

  it('writes encrypted credentials the encrypted store can read back', async () => {
    const client = fakeClient();
    const source = createS3Source({ bucket: 'b', prefix: 'creds/', client });
    const envelope = JSON.stringify(await encryptCredential(credential, 'pw'));
    expect(await source.write('abc.enc.json', envelope)).toBe('s3://b/creds/abc.enc.json');
    const store = createCredentialStore({ source, encrypted: true });
    expect(await store.get('https://viewer.test/abc', { password: 'pw' })).toEqual({ credential });
  });

  it('uses a conditional put when overwriting is not allowed', async () => {
    const client = fakeClient();
    const source = createS3Source({ bucket: 'b', client });
    await source.write('a.json', 'first', { overwrite: false });
    expect(client.sent[0].input.IfNoneMatch).toBe('*');
    await expect(source.write('a.json', 'second', { overwrite: false })).rejects.toMatchObject({
      code: 'ALREADY_EXISTS',
    });
    await source.write('a.json', 'third');
    expect(client.sent[2].input).not.toHaveProperty('IfNoneMatch');
    expect(await source.read('a.json')).toBe('third');
  });

  it('surfaces write errors other than an existing object', async () => {
    const denied = Object.assign(new Error('denied'), { $metadata: { httpStatusCode: 403 } });
    const source = createS3Source({
      bucket: 'b',
      client: { send: async () => Promise.reject(denied) },
    });
    await expect(source.write('a.json', 'x', { overwrite: false })).rejects.toBe(denied);
  });

  it('is built from S3_* environment variables', async () => {
    const source = createSourceFromConfig(
      getConfig({ CREDENTIAL_STORE: 's3', S3_BUCKET: 'b', S3_ENDPOINT: 'http://127.0.0.1:1' })
    );
    expect(typeof source.read).toBe('function');
  });
});

describe('createSourceFromConfig', () => {
  it('rejects unknown store types', () => {
    expect(() => createSourceFromConfig(getConfig({ CREDENTIAL_STORE: 'nope' }))).toThrow(
      /Unknown CREDENTIAL_STORE.*http/
    );
  });
});
