import { isIPv4 } from "node:net";
import { SignJWT, jwtVerify } from "jose";
import type { ResponseCookie } from "next/dist/compiled/@edge-runtime/cookies";
import { env } from "@/lib/env";

export const SESSION_COOKIE = "prototype_session";
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

function sessionSecret() {
  if (!env.sessionSigningSecret || env.sessionSigningSecret.length < 32) {
    throw new Error("SESSION_SIGNING_SECRET 至少需要 32 个字符");
  }
  return new TextEncoder().encode(env.sessionSigningSecret);
}

export async function createSessionToken(userId: string, sessionVersion: number) {
  return new SignJWT({ type: "session", sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(sessionSecret());
}

export async function verifySessionToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    return payload.type === "session"
      && payload.sub
      && typeof payload.sessionVersion === "number"
      ? { userId: payload.sub, sessionVersion: payload.sessionVersion }
      : null;
  } catch {
    return null;
  }
}

export function authCookieRequiresSecureTransport() {
  if (process.env.NODE_ENV !== "production") return false;
  if (process.env.ALLOW_HTTP_AUTH === "true" && !env.authCookieDomain) {
    try {
      const { protocol, hostname } = new URL(env.manageUrl);
      if (protocol === "http:" && isIPv4(hostname)) return false;
    } catch {
      return true;
    }
  }
  if (process.env.ALLOW_LAN_HTTP_AUTH !== "true" || env.authCookieDomain) return true;

  try {
    const { protocol, hostname } = new URL(env.manageUrl);
    const isPrivateIp = isIPv4(hostname) &&
      /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(hostname);
    return protocol !== "http:" || !isPrivateIp;
  } catch {
    return true;
  }
}

export function sessionCookieOptions(): Partial<ResponseCookie> {
  return {
    domain: env.authCookieDomain || undefined,
    path: "/",
    httpOnly: true,
    secure: authCookieRequiresSecureTransport(),
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    priority: "high",
  };
}
