import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

const VERSION = "v1";

function encryptionKey(purpose?: string) {
  const secret = env.sharePasswordEncryptionKey;
  if (!secret || secret.length < 32) {
    throw new Error("缺少有效的 SHARE_PASSWORD_ENCRYPTION_KEY");
  }
  const hash = createHash("sha256").update(secret, "utf8");
  if (purpose) hash.update("\0").update(purpose);
  return hash.digest();
}

export function encryptServerSecret(value: string, purpose?: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(purpose), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptServerSecret(payload: string | null | undefined, purpose?: string) {
  if (!payload) return null;
  const [version, ivValue, tagValue, encryptedValue] = payload.split(".");
  if (version !== VERSION || !ivValue || !tagValue || !encryptedValue) return null;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(purpose),
      Buffer.from(ivValue, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
