import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import os from 'os';
import path from 'path';
import {
  createEncryptedFileStore,
  encryptCredential,
} from '../src/stores/encrypted-file-store.js';
import { createFileStore } from '../src/stores/file-store.js';
import { credential } from './helpers.js';

let dir;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'cv-'));
  return () => rmSync(dir, { recursive: true, force: true });
});

describe('file store', () => {
  it('reads a JSON credential by the last path segment of the ID', async () => {
    writeFileSync(path.join(dir, 'abc.json'), JSON.stringify(credential));
    const store = createFileStore({ dir });
    expect(await store.get('https://viewer.test/abc')).toEqual({ credential });
  });

  it('returns a JWT credential as a string', async () => {
    writeFileSync(path.join(dir, 'jwt.json'), 'a.b.c\n');
    const store = createFileStore({ dir });
    expect(await store.get('https://viewer.test/jwt')).toEqual({ credential: 'a.b.c' });
  });

  it('returns null for missing files and unsafe keys', async () => {
    const store = createFileStore({ dir });
    expect(await store.get('https://viewer.test/missing')).toBeNull();
    expect(await store.get('https://viewer.test/..')).toBeNull();
    expect(await store.get('')).toBeNull();
  });
});

describe('encrypted file store', () => {
  async function save(key, password) {
    const envelope = await encryptCredential(credential, password);
    writeFileSync(path.join(dir, `${key}.enc.json`), JSON.stringify(envelope));
    return envelope;
  }

  it('decrypts with the right password', async () => {
    await save('abc', 'correct horse');
    const store = createEncryptedFileStore({ dir });
    expect(await store.get('https://viewer.test/abc', { password: 'correct horse' })).toEqual({
      credential,
    });
  });

  it('does not store the plaintext', async () => {
    const envelope = await save('abc', 'pw');
    expect(JSON.stringify(envelope)).not.toContain('Example Issuer');
  });

  it('uses a fresh salt and IV for every encryption', async () => {
    const a = await encryptCredential(credential, 'pw');
    const b = await encryptCredential(credential, 'pw');
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects a wrong password', async () => {
    await save('abc', 'right');
    const store = createEncryptedFileStore({ dir });
    await expect(store.get('https://viewer.test/abc', { password: 'wrong' })).rejects.toMatchObject({
      code: 'INVALID_PASSWORD',
    });
  });

  it('asks for a password before revealing whether an ID exists', async () => {
    const store = createEncryptedFileStore({ dir });
    await expect(store.get('https://viewer.test/missing')).rejects.toMatchObject({
      code: 'PASSWORD_REQUIRED',
    });
    expect(await store.get('https://viewer.test/missing', { password: 'x' })).toBeNull();
  });
});
