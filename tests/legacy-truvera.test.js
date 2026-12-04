import crypto from 'crypto';
import nacl from 'tweetnacl';
import { getConfig } from '../src/config.js';
import { createCredentialStore, createStoreFromConfig } from '../src/stores/credential-store.js';
import { encryptCredential } from '../src/stores/envelope.js';
import { createHttpSource } from '../src/stores/http-source.js';
import {
  decryptLegacyCredential,
  encryptLegacyCredential,
  legacyObjectName,
} from '../src/stores/legacy-truvera.js';
import { credential, createMemorySource } from './helpers.js';

const NONCE = Buffer.from('DOCK'.padEnd(24), 'utf8');
const HEX_ID = '0060dffda5cdc431b78caf23e920caa2557bb77796ff38c663def720ccb447ad';

describe('legacy Truvera format', () => {
  it('names objects by host and sha256 of the full credential ID', () => {
    // Matches the object Truvera stored for this testnet credential.
    expect(legacyObjectName(`https://creds-testnet.truvera.io/${HEX_ID}`)).toBe(
      'creds-testnet.truvera.io/c23cf59e9c3202f55215647dc04fd4ae7d7231814e377a1aff54902c25535b76'
    );
  });

  it('decrypts with the md5-derived key', () => {
    const hex = encryptLegacyCredential(credential, 'test');
    expect(hex).toMatch(/^[0-9a-f]+$/);
    expect(decryptLegacyCredential(`${hex}\n`, 'test')).toEqual(credential);
  });

  it('decrypts the oldest format, keyed by the padded password', () => {
    const key = Buffer.from('old-pass'.padEnd(32, '0'), 'utf8');
    const text = encodeURIComponent(JSON.stringify(credential));
    const hex = Buffer.from(nacl.secretbox(Buffer.from(text), NONCE, key)).toString('hex');
    expect(decryptLegacyCredential(hex, 'old-pass')).toEqual(credential);
  });

  it('removes the \\x19 control character before parsing', () => {
    const hex = encryptLegacyCredential(`{"name":"a\x19b"}`, 'pw');
    expect(decryptLegacyCredential(hex, 'pw')).toEqual({ name: 'ab' });
  });

  it('rejects a wrong password, including ones too long for the oldest format', () => {
    const hex = encryptLegacyCredential(credential, 'right');
    expect(() => decryptLegacyCredential(hex, 'wrong')).toThrow(
      expect.objectContaining({ code: 'INVALID_PASSWORD' })
    );
    expect(() => decryptLegacyCredential(hex, 'x'.repeat(40))).toThrow(
      expect.objectContaining({ code: 'INVALID_PASSWORD' })
    );
  });

  it('rejects data that is not hex ciphertext', () => {
    expect(() => decryptLegacyCredential('{"v":1}', 'pw')).toThrow(/Unsupported legacy/);
    expect(() => decryptLegacyCredential('abcd', 'pw')).toThrow(/Unsupported legacy/);
  });
});

describe('credential store with legacy base URIs', () => {
  const bases = ['https://creds.truvera.io', 'https://creds.dock.io'];

  function storeWith(files) {
    const source = createMemorySource(files);
    return createCredentialStore({ source, encrypted: true, legacyBaseUris: bases });
  }

  it('finds a legacy credential under any of the base URIs', async () => {
    const name = legacyObjectName(`https://creds.dock.io/${HEX_ID}`);
    const store = storeWith({ [name]: encryptLegacyCredential(credential, 'pw') });
    expect(await store.get(`https://viewer.test/${HEX_ID}`, { password: 'pw' })).toEqual({
      credential,
    });
    await expect(
      store.get(`https://viewer.test/${HEX_ID}`, { password: 'no' })
    ).rejects.toMatchObject({
      code: 'INVALID_PASSWORD',
    });
    expect(await store.get('https://viewer.test/other', { password: 'pw' })).toBeNull();
  });

  it('prefers a current-format credential with the same key', async () => {
    const newer = { ...credential, id: 'newer' };
    const store = storeWith({
      [`${HEX_ID}.enc.json`]: JSON.stringify(await encryptCredential(newer, 'pw')),
      [legacyObjectName(`https://creds.truvera.io/${HEX_ID}`)]: encryptLegacyCredential(
        credential,
        'pw'
      ),
    });
    expect((await store.get(`x/${HEX_ID}`, { password: 'pw' })).credential.id).toBe('newer');
  });

  it('still asks for a password before reading anything', async () => {
    const store = storeWith({});
    await expect(store.get(`x/${HEX_ID}`)).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
  });

  it('requires encrypted mode', () => {
    expect(() =>
      createCredentialStore({ source: createMemorySource(), legacyBaseUris: bases })
    ).toThrow(/CREDENTIALS_ENCRYPTED/);
  });

  it('is configured from LEGACY_CREDENTIAL_BASE_URIS', () => {
    expect(
      getConfig({
        LEGACY_CREDENTIAL_BASE_URIS: ' https://creds.truvera.io/ ,https://creds.dock.io',
      }).legacyCredentialBaseUris
    ).toEqual(bases);
    expect(getConfig({}).legacyCredentialBaseUris).toEqual([]);
    expect(() => getConfig({ LEGACY_CREDENTIAL_BASE_URIS: 'creds.truvera.io' })).toThrow(
      /not an http/
    );
    expect(() =>
      createStoreFromConfig(getConfig({ LEGACY_CREDENTIAL_BASE_URIS: 'https://creds.truvera.io' }))
    ).toThrow(/CREDENTIALS_ENCRYPTED/);
  });

  it('reads legacy object names over HTTP without encoding the slash', async () => {
    const calls = [];
    const fetch = async (url) => {
      calls.push(url);
      return { status: 404, ok: false, text: async () => '' };
    };
    const source = createHttpSource({ baseUrl: 'https://cdn.test/dump/', fetch });
    await source.read(legacyObjectName(`https://creds.truvera.io/${HEX_ID}`));
    const hash = crypto
      .createHash('sha256')
      .update(`https://creds.truvera.io/${HEX_ID}`)
      .digest('hex');
    expect(calls[0]).toBe(`https://cdn.test/dump/creds.truvera.io/${hash}`);
  });
});
