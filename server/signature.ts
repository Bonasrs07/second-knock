const encoder = new TextEncoder();
/** Older than this, a correct signature is refused: somebody may have copied it. */
const MAX_AGE = 5 * 60;

const keyOf = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

const toHex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** What the gateway puts in the header: the time, and a signature over the time and the body. */
export async function sign(secret: string, time: number, body: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await keyOf(secret), encoder.encode(`${time}.${body}`));
  return `t=${time},v1=${toHex(signature)}`;
}

/** `body` has to be the text exactly as it arrived. Reading it as JSON and writing it again can change it. */
export async function isGenuine(secret: string, header: string | undefined, body: string): Promise<boolean> {
  const [, time, hex] = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? '') ?? [];
  if (!time || !hex) return false;
  if (Math.abs(Date.now() / 1000 - Number(time)) > MAX_AGE) return false;

  const signature = Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16));
  // verify() takes the same time for every wrong signature, so nobody can guess it byte by byte.
  return crypto.subtle.verify('HMAC', await keyOf(secret), signature, encoder.encode(`${time}.${body}`));
}
