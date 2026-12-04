import { escapeHTML } from './sanitize.js';

// Assets are linked by path, not SITE_URL, so they load from whatever address the page was
// opened on (for example localhost vs 127.0.0.1, or behind a proxy).
export function wrapHTMLTags(content, { title, styles = ['globals'], extraHead = '' }) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="minimum-scale=1, initial-scale=1, width=device-width" />
    ${styles.map((style) => `<link rel="stylesheet" href="/styles/${style}.css"/>`).join('\n')}
    <title>${escapeHTML(title)}</title>
    <style>html { -webkit-print-color-adjust: exact; }</style>
    ${extraHead}
  </head>
  <body style="-webkit-print-color-adjust:exact;">
    ${content}
  </body>
</html>`;
}

export function errorPage(message, config) {
  return wrapHTMLTags(
    `
    <div class="password-wrapper">
      <div class="password-form">
        <h1>Something went wrong</h1>
        <p>${escapeHTML(message)}</p>
      </div>
    </div>
  `,
    { title: config.pageTitle }
  );
}

// Submits a password from a share link's fragment (#p=<base64url>, see share-link.js). The
// fragment is removed from the address bar first, so it is not kept in the URL or history, and
// a wrong password cannot cause a resubmit loop.
export const FRAGMENT_PASSWORD_SCRIPT = `(function () {
  var match = /(?:^#|&)p=([^&]*)/.exec(location.hash);
  if (!match) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    var b64 = decodeURIComponent(match[1]).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var bytes = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
    var form = document.querySelector('.password-form');
    form.elements.p.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    form.style.visibility = 'hidden';
    form.submit();
  } catch (e) {
    // Malformed fragment: leave the form for the visitor to type the password.
  }
})();`;

export function passwordPage(config, error = '') {
  return wrapHTMLTags(
    `
    <div class="password-wrapper">
      <form method="POST" class="password-form">
        <img src="/circle-bg.svg" class="circle-bg" alt="" />
        <img src="/lock-icon.svg" class="lock-icon" alt="" />
        <h1>Password Protected</h1>
        <p>${escapeHTML(error || 'Please enter the password created with this credential.')}</p>
        <input type="password" name="p" placeholder="Password" autocomplete="off" />
        <br />
        <input type="submit" value="View credential" />
      </form>
    </div>
    <script>${FRAGMENT_PASSWORD_SCRIPT}</script>
  `,
    { title: config.pageTitle }
  );
}
