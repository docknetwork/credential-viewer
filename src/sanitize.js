// Escapes a value for safe use in HTML text and in quoted attribute values.
export function escapeHTML(value) {
  if (value === undefined || value === null) {
    return '';
  }
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Only allow URLs that are safe to use as an <img src>: https, or inline raster images.
export function safeImageURL(value) {
  if (typeof value !== 'string') {
    return '';
  }
  const url = value.trim();
  if (/^https:\/\//i.test(url) || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(url)) {
    return url;
  }
  return '';
}
