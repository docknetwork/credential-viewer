// A link that opens a password-protected credential without asking for the password.
//
// The password goes in the URL fragment (#p=<base64url>). Browsers never send the fragment to
// the server, so it stays out of server and proxy logs. The password page's script reads it,
// removes it from the address bar, and submits it like the password form.
export function shareLink(url, password) {
  return `${url}#p=${Buffer.from(password, 'utf8').toString('base64url')}`;
}
