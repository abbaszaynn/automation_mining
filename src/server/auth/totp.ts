import { Secret, TOTP } from "otpauth";
import QRCode from "qrcode";
import { decryptString, encryptString, randomToken, sha256 } from "./crypto";

const ISSUER = "Durr & Zircon Ops";

function totp(secretBase32: string, label: string) {
  return new TOTP({
    issuer: ISSUER,
    label,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  });
}

export function newTotpSecret() {
  return new Secret({ size: 20 }).base32;
}

export const sealTotpSecret = (base32: string) => encryptString(base32, "totp");
export const openTotpSecret = (sealed: string) => decryptString(sealed, "totp");

/** Accepts the current code and one step either side for clock drift. */
export function checkTotp(base32: string, code: string, label = "user") {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  return totp(base32, label).validate({ token: clean, window: 1 }) !== null;
}

export async function totpQr(base32: string, email: string) {
  const uri = totp(base32, email).toString();
  return { uri, dataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
}

/** Ten single-use recovery codes. Only hashes are stored. */
export function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const raw = randomToken(8).replace(/[^A-Za-z0-9]/g, "").slice(0, 10).toUpperCase().padEnd(10, "X");
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  return { codes, hashes: codes.map((c) => sha256(c)) };
}

export function devCurrentCode(base32: string) {
  return totp(base32, "dev").generate();
}
