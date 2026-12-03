import { escapeHTML } from './sanitize.js';

export function wrapHTMLTags(content, { siteUrl, title, styles = ['globals'], extraHead = '' }) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="minimum-scale=1, initial-scale=1, width=device-width" />
    ${styles
      .map((style) => `<link rel="stylesheet" href="${siteUrl}/styles/${style}.css"/>`)
      .join('\n')}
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
    { siteUrl: config.siteUrl, title: config.pageTitle }
  );
}

export function passwordPage(config, error = '') {
  return wrapHTMLTags(
    `
    <div class="password-wrapper">
      <form method="POST" class="password-form">
        <img src="${config.siteUrl}/circle-bg.svg" class="circle-bg" alt="" />
        <img src="${config.siteUrl}/lock-icon.svg" class="lock-icon" alt="" />
        <h1>Password Protected</h1>
        <p>${escapeHTML(error || 'Please enter the password created with this credential.')}</p>
        <input type="password" name="p" placeholder="Password" autocomplete="off" />
        <br />
        <input type="submit" value="View credential" />
      </form>
    </div>
  `,
    { siteUrl: config.siteUrl, title: config.pageTitle }
  );
}
