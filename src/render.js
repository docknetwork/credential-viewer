import { getVCHTML } from '@docknetwork/prettyvc';
import QRCode from 'qrcode';
import { escapeHTML, safeImageURL } from './sanitize.js';
import { wrapHTMLTags } from './html.js';

const TRANSPARENT_PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAA7EAAAOxAGVKw4bAAAAC0lEQVQImWNgAAIAAAUAAWJVMogAAAAASUVORK5CYII=';

// Page sizes in mm, portrait
const PAGE_SIZES = {
  a4: { w: 210, h: 297 },
  creditcard: { w: 53.98, h: 85.6 },
};

// Stylesheets shipped for prettyvc's built-in (non-liquid) templates
const TEMPLATE_CSS = {
  card: 'card',
  credential: 'diploma',
  diploma: 'diploma',
  hackathon: 'hackathon',
};

function printStyles(size, orientation) {
  const page = PAGE_SIZES[size] || PAGE_SIZES.a4;
  const portrait = orientation !== 'landscape';
  return `@page { size: ${portrait ? page.w : page.h}mm ${portrait ? page.h : page.w}mm; }`;
}

async function qrImage(url) {
  try {
    return await QRCode.toDataURL(url, { type: 'png' });
  } catch (e) {
    return TRANSPARENT_PIXEL;
  }
}

function badgeHTML(result, config) {
  if (!result) {
    return '';
  }
  if (result.verified) {
    return `
      <div class="dock-verified">
        <img src="${config.siteUrl}/check.svg" alt="" />
        Verified
        <span class="tooltip">${escapeHTML(config.verifiedTooltip)}</span>
      </div>`;
  }
  return `
    <div class="dock-verified error">
      ${result.error ? `<span class="tooltip">${escapeHTML(result.error)}</span>` : ''}
      <img src="${config.siteUrl}/error.svg" alt="" />
      Invalid Credential
    </div>`;
}

function issuerHTML(credential) {
  const issuer = credential.issuer || {};
  const issuerId = typeof issuer === 'string' ? issuer : issuer.id;
  const logo = typeof issuer === 'object' ? safeImageURL(issuer.logo || issuer.image) : '';
  const name = (typeof issuer === 'object' && issuer.name) || 'Unnamed Issuer';
  return `
    <div class="cred-info-wrapper">
      <h2>Issued By</h2>
      <div class="cred-issuer-wrapper">
        ${logo ? `<img class="cred-issuer-logo" alt="Issuer Logo" src="${escapeHTML(logo)}" />` : ''}
        <div>
          <h4>${escapeHTML(name)}</h4>
          <p>${escapeHTML(issuerId)}</p>
        </div>
      </div>
    </div>`;
}

// Renders a full HTML page for a JSON credential. Performs no network calls.
//   verificationResult: { verified, error? } | null (null hides the badge)
//   qrUrl: URL encoded in the template's QR code, or '' for none
export async function renderCredentialPage(
  credential,
  { verificationResult = null, qrUrl = '', timezoneOffset = 0, config }
) {
  const liquidOptions = {};
  if (timezoneOffset) {
    liquidOptions.timezoneOffset = parseInt(timezoneOffset, 10);
  }

  const vc = await getVCHTML(credential, {
    liquidOptions,
    generateQRImage: qrUrl ? () => qrImage(qrUrl) : () => TRANSPARENT_PIXEL,
  });
  const { html, templateId, orientation = 'landscape', size = 'a4' } = vc;

  const templateHTML =
    templateId === 'liquid'
      ? `<div class="prettyvc-renderer prettyvc-${escapeHTML(size)}-${escapeHTML(
          orientation
        )} prettyvc-scale-auto">${html}</div>`
      : html;

  const styles = ['globals', 'prettyvc'];
  if (TEMPLATE_CSS[templateId]) {
    styles.push(TEMPLATE_CSS[templateId]);
  }

  const brandLogo = safeImageURL(config.brandLogoUrl);

  const body = `
    <div class="body-wrapper-padded">
      <div class="cred-wrapper">
        ${templateHTML}
        <div class="verify-wrapper">
          ${badgeHTML(verificationResult, config)}
          ${brandLogo ? `<img src="${escapeHTML(brandLogo)}" class="powered-by-dock" alt="" />` : ''}
        </div>
      </div>
      ${issuerHTML(credential)}
    </div>`;

  return wrapHTMLTags(body, {
    siteUrl: config.siteUrl,
    title: config.pageTitle,
    styles,
    extraHead: `<style>${printStyles(size, orientation)}</style>`,
  }).replace(/>\s+</g, '><');
}
