import vm from 'vm';
import { FRAGMENT_PASSWORD_SCRIPT, passwordPage } from '../src/html.js';
import { shareLink } from '../src/share-link.js';
import { testConfig } from './helpers.js';

// Runs the password page's script against a stubbed browser at `href`.
function runScript(href) {
  const url = new URL(href);
  const form = { elements: { p: { value: '' } }, style: {}, submitted: false };
  form.submit = () => {
    form.submitted = true;
  };
  const history = { replacedWith: null, replaceState: (s, t, u) => (history.replacedWith = u) };
  vm.runInNewContext(FRAGMENT_PASSWORD_SCRIPT, {
    location: { hash: url.hash, pathname: url.pathname, search: url.search },
    history,
    document: { querySelector: (sel) => (sel === '.password-form' ? form : null) },
    atob,
    TextDecoder,
    Uint8Array,
  });
  return { form, history };
}

describe('share links', () => {
  it('put the password in the fragment, not the query string', () => {
    const link = new URL(shareLink('https://viewer.test/abc', 'pässwörd 🔑'));
    expect(link.pathname).toBe('/abc');
    expect(link.search).toBe('');
    expect(link.hash).toMatch(/^#p=[A-Za-z0-9_-]+$/);
  });

  it('are submitted by the password page, with the fragment removed first', () => {
    const password = 'pässwörd 🔑+/=';
    const { form, history } = runScript(shareLink('https://viewer.test/abc?disableQR=1', password));
    expect(history.replacedWith).toBe('/abc?disableQR=1');
    expect(form.elements.p.value).toBe(password);
    expect(form.style.visibility).toBe('hidden');
    expect(form.submitted).toBe(true);
  });

  it('accept standard base64 too', () => {
    const p = encodeURIComponent(Buffer.from('a?b>c', 'utf8').toString('base64'));
    expect(runScript(`https://viewer.test/abc#p=${p}`).form.elements.p.value).toBe('a?b>c');
  });

  it('do nothing without a #p= fragment', () => {
    const { form, history } = runScript('https://viewer.test/abc#other');
    expect(form.submitted).toBe(false);
    expect(history.replacedWith).toBeNull();
  });

  it('leave the form usable when the fragment is malformed', () => {
    const { form, history } = runScript('https://viewer.test/abc#p=%%%');
    expect(history.replacedWith).toBe('/abc');
    expect(form.submitted).toBe(false);
    expect(form.style.visibility).toBeUndefined();
  });

  it('are handled on the password page', () => {
    const html = passwordPage(testConfig());
    expect(html).toContain(FRAGMENT_PASSWORD_SCRIPT);
    expect(html).toContain('class="password-form"');
    expect(html).toContain('name="p"');
  });
});
