// An authenticator app for tests: reads the secret out of the `otpauth://` URI the two-factor
// set-up returns, and makes the current code from it (RFC 6238: HMAC-SHA1, 30 s, 6 digits).
import { createHmac } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const fromBase32 = (text: string) => {
  let bits = '';
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const value = BASE32.indexOf(char);
    if (value < 0) throw new Error(`Not base32: ${char}`);
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((b) => parseInt(b, 2)));
};

/** The key in an `otpauth://totp/...?secret=<base32>` URI, as bytes. */
export const totpKeyOf = (uri: string) => {
  const secret = new URL(uri).searchParams.get('secret');
  if (!secret) throw new Error('No secret in the TOTP URI');
  return fromBase32(secret);
};

/** The code an authenticator app shows for `key` now (or `offset` periods away). */
export const totpCode = (key: Buffer, offset = 0) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const at = hmac[hmac.length - 1]! & 0xf;
  const value = (hmac.readUInt32BE(at) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, '0');
};
