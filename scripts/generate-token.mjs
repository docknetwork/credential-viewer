// Prints a random API token for STORE_API_TOKENS.
//
//   npm run generate-token
import crypto from 'crypto';

console.warn('Add this to STORE_API_TOKENS as <caller-name>:<token>. Keep it secret.');
process.stdout.write(`${crypto.randomBytes(32).toString('base64url')}\n`);
