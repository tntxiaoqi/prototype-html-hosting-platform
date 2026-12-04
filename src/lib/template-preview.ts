import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { withBasePath } from "@/lib/app-path";
import { env, isDemoMode } from "@/lib/env";

const previewLifetimeSeconds = 30 * 60;

declare global {
  var __prototypeTemplatePreviewKey: Buffer | undefined;
}

function signature(id: string, bundleId: string, expires: string) {
  const key = isDemoMode
    ? (globalThis.__prototypeTemplatePreviewKey ??= randomBytes(32))
    : env.sessionSigningSecret;
  if (!key || key.length < 32) throw new Error("缺少有效的模板预览签名密钥");
  return createHmac("sha256", key).update(`template-preview:v2:${id}:${bundleId}:${expires}`).digest();
}

export function createTemplatePreviewToken(id: string, bundleId: string) {
  const expires = String(Math.floor(Date.now() / 1000) + previewLifetimeSeconds);
  return `${bundleId}.${expires}.${signature(id, bundleId, expires).toString("base64url")}`;
}

export function getTemplatePreviewBundleId(id: string, token: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.\d{10,12}\.[\w-]{43}$/.test(token)) return null;
  const [bundleId, expires, signed] = token.split(".");
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return null;
  return timingSafeEqual(signature(id, bundleId, expires), Buffer.from(signed, "base64url")) ? bundleId : null;
}

export function templatePreviewRoot(id: string, token: string) {
  return withBasePath(`/api/templates/${encodeURIComponent(id)}/preview-content/${encodeURIComponent(token)}/`);
}

export function templatePreviewHeaders(request: Request, id: string, token: string) {
  const url = new URL(process.env.NODE_ENV === "production" ? env.manageUrl : request.url);
  if (process.env.NODE_ENV !== "production") {
    const host = request.headers.get("host");
    // Next can normalize request.url to localhost even when the browser uses 127.0.0.1.
    if (host && /^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d{1,5})?$/i.test(host)) url.host = host;
  }
  const origin = url.origin;
  const files = `${origin}${templatePreviewRoot(id, token)}`;
  const policy = [
    "sandbox allow-scripts",
    "default-src 'none'",
    `script-src 'unsafe-inline' ${files}`,
    `style-src 'unsafe-inline' ${files}`,
    `img-src data: blob: ${files}`,
    `font-src data: ${files}`,
    `media-src data: blob: ${files}`,
    `connect-src ${files}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
  return {
    "Content-Security-Policy": policy,
    "Access-Control-Allow-Origin": "null",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}
