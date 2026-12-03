import { escapeHTML, safeImageURL } from '../src/sanitize.js';
import { ensureJSONVC } from '../src/ensure-json-vc.js';

describe('sanitize', () => {
  it('escapes HTML and attribute quotes', () => {
    expect(escapeHTML(`<a href="x">'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#039;&lt;/a&gt;');
    expect(escapeHTML(undefined)).toBe('');
  });

  it('only allows https and inline raster image URLs', () => {
    expect(safeImageURL('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(safeImageURL('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(safeImageURL('javascript:alert(1)')).toBe('');
    expect(safeImageURL('http://example.com/a.png')).toBe('');
    expect(safeImageURL('data:image/svg+xml;base64,AAAA')).toBe('');
    expect(safeImageURL(null)).toBe('');
  });
});

describe('ensureJSONVC', () => {
  it('decodes the vc claim of a JWT', () => {
    const body = Buffer.from(JSON.stringify({ vc: { id: 'x' } })).toString('base64url');
    expect(ensureJSONVC(`h.${body}.s`)).toEqual({ id: 'x' });
  });

  it('rejects values that are neither JSON nor a JWT', () => {
    expect(() => ensureJSONVC('nope')).toThrow();
    expect(() => ensureJSONVC(42)).toThrow();
  });
});
