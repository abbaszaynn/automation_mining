import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../env";

/** Separate keys per purpose, all derived from APP_SECRET. */
function key(purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", env.appSecret, Buffer.alloc(0), `dz-ops:${purpose}`, 32));
}

export function sha256(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** AES-256-GCM. Layout: iv(12) | tag(16) | ciphertext. */
export function encrypt(plain: Buffer, purpose: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decrypt(blob: Buffer, purpose: string): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key(purpose), blob.subarray(0, 12));
  decipher.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
}

export const encryptString = (s: string, purpose: string) =>
  encrypt(Buffer.from(s, "utf8"), purpose).toString("base64");

export const decryptString = (s: string, purpose: string) =>
  decrypt(Buffer.from(s, "base64"), purpose).toString("utf8");
