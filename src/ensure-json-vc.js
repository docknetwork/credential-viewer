import base64url from 'base64url';

// Accepts a JSON-LD credential object or a JWT-encoded credential and returns the JSON form.
export function ensureJSONVC(jsonOrJWT) {
  if (typeof jsonOrJWT === 'string') {
    const jwtBody = jsonOrJWT.split('.')[1];
    if (!jwtBody) {
      throw new Error('Credential is neither JSON nor a JWT');
    }
    const body = JSON.parse(base64url.decode(jwtBody));
    return body.vc || body;
  }

  if (!jsonOrJWT || typeof jsonOrJWT !== 'object') {
    throw new Error('Credential is neither JSON nor a JWT');
  }

  return jsonOrJWT;
}
