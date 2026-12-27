/** Codes from an authenticator app (RFC 6238): six digits, a new one every half minute. */
import { sameBytes } from "./secrets";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD = 30;
/** One either side, for a clock that is a little off. */
const LEEWAY = [0, -1, 1];

/** A new secret, in the letters authenticator apps take. */
export function newSecret(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    (byte) => ALPHABET[byte % ALPHABET.length],
  ).join("");
}

/** What the QR code says. */
export function setUpAddress(secret: string, issuer: string, email: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  const details = new URLSearchParams({
    algorithm: "SHA1", digits: "6", issuer, period: String(PERIOD), secret,
  });
  return `otpauth://totp/${label}?${details.toString()}`;
}

/** The half minute this code belongs to, or null when it is wrong. */
export async function stepOf(code: string, secret: string, now = Date.now()): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"],
  );
  const current = Math.floor(now / 1000 / PERIOD);
  let found: number | null = null;
  // All of them every time, so the answer takes as long whichever it is.
  for (const away of LEEWAY) {
    const step = current + away;
    const counter = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(step));
    const mac = new DataView(await crypto.subtle.sign("HMAC", key, counter.buffer));
    const offset = mac.getUint8(mac.byteLength - 1) & 0xF;
    const digits = String((mac.getUint32(offset) & 0x7F_FF_FF_FF) % 1_000_000).padStart(6, "0");
    if (sameBytes(encoder.encode(digits), encoder.encode(code))) found ??= step;
  }
  return found;
}

function decode(secret: string): Uint8Array<ArrayBuffer> {
  let bits = 0;
  let held = 0;
  const bytes: number[] = [];
  for (const letter of secret.replaceAll("=", "").toUpperCase()) {
    const value = ALPHABET.indexOf(letter);
    if (value === -1) throw new Error("the authenticator's secret is not base32");
    held = (held << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((held >> bits) & 0xFF);
    }
  }
  return Uint8Array.from(bytes);
}
