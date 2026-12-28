import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { defaultTreeAdapter, parse } from "parse5";
import { normalizeBasePath, prefixWithBasePath, urlUnderBase, withBasePath as appPath } from "@/lib/app-path";
import { env } from "@/lib/env";
import { platformLogoPath } from "@/lib/brand";
import { VISITOR_COOKIE } from "@/lib/visitor-session";
import { readPrototypePrd } from "@/lib/prototype-prd";

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function redirectToLogin(requestUrl: string) {
  const login = new URL(urlUnderBase(env.manageUrl, "/login"));
  const returnTo = viewerReturnTo(requestUrl, env.demoUrl);
  login.searchParams.set("returnTo", returnTo.toString());
  return NextResponse.redirect(login);
}

export function viewerReturnTo(requestUrl: string, demoUrl: string) {
  const requested = new URL(requestUrl);
  const returnTo = new URL(demoUrl);
  const demoBasePath = normalizeBasePath(returnTo.pathname);
  returnTo.pathname = prefixWithBasePath(requested.pathname, demoBasePath);
  returnTo.search = requested.search;
  returnTo.hash = "";
  return returnTo;
}

export function attachVisitorCookie(response: NextResponse, visitorId: string) {
  response.cookies.set(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  return response;
}

function withBasePath(html: string, basePath: string, force = false) {
  if (!force && /<base\s/i.test(html)) return html;
  const normalized = `/${basePath.replace(/^\/+|\/+$/g, "")}/`;
  const base = `<base href="${escapeHtml(normalized)}">`;
  return /<head(?:\s[^>]*)?>/i.test(html)
    ? html.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${base}`)
    : `${base}${html}`;
}

export function viewerAnnotationVersion(request: Request, version: number) {
  const enabled = process.env.PROTOTYPE_ANNOTATIONS_ENABLED ?? (process.env.NODE_ENV === "development" ? "true" : "false");
  return enabled === "true" && request.headers.get("x-prototype-preview-capture") !== "1" ? version : undefined;
}

export function viewerAnnotationScope(projectId: string, actorId: string) {
  return createHash("sha256").update(JSON.stringify([projectId, actorId])).digest("hex");
}

function injectViewerScript(html: string, script: string) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const element = doc.childNodes.find(defaultTreeAdapter.isElementNode);
  if (!element) return html;
  const children = element.childNodes.filter(defaultTreeAdapter.isElementNode);
  const head = children.find((node) => node.tagName === "head")?.sourceCodeLocation;
  const body = children.find((node) => node.tagName === "body")?.sourceCodeLocation;
  // Use parser offsets to leave the uploaded markup and its document mode intact.
  const offset = head?.endTag?.startOffset ?? head?.startTag?.endOffset ?? body?.startTag?.endOffset;
  return offset === undefined ? html + script : html.slice(0, offset) + script + html.slice(offset);
}

function withAnnotationToolbar(html: string, version: number | undefined, annotationScope?: string) {
  if (version === undefined) return html;
  const scriptUrl = new URL(appPath("/project/annotation-toolbar.js"), env.demoUrl).href;
  const scopeAttribute = annotationScope ? ` data-prototype-annotation-scope="${escapeHtml(annotationScope)}"` : "";
  return injectViewerScript(html, `<script async src="${escapeHtml(scriptUrl)}" data-prototype-version="${version}"${scopeAttribute}></script>`);
}

type PrdViewerMode = "managed" | "readonly";

function withPrdViewerMode(html: string, mode: PrdViewerMode, knownPrd = false) {
  if (!knownPrd && readPrototypePrd(html) === null) return html;
  const managed = mode === "managed";
  const origin = escapeHtml(new URL(env.manageUrl).origin);
  const marker = managed ? `<meta name="prototype-prd-managed" content="${origin}">`
    : '<meta name="prototype-prd-readonly" content="1">';
  const styles = managed ? "#prd-panel,#prd-open,#prd-divider,#compact-view" : "#prd-edit,#prd-save-local,#prd-editor,#prd-conflict";
  const bridgeUrl = new URL(appPath("/project/prd-review-bridge.js"), env.demoUrl).href;
  const bridge = managed ? `<script defer src="${escapeHtml(bridgeUrl)}" data-review-origin="${origin}"></script>` : "";
  return injectViewerScript(html, marker + `<style>${styles}{display:none!important}</style>` + bridge);
}

export function prototypeHtmlResponse(
  html: string,
  options: {
    basePath: string; visitorId?: string; forceBase?: boolean; annotationVersion?: number;
    annotationScope?: string; teamReviewBridge?: boolean; prdMode?: PrdViewerMode; knownPrd?: boolean;
  },
) {
  const original = withBasePath(html, options.basePath, options.forceBase);
  let body = withAnnotationToolbar(original, options.annotationVersion, options.annotationScope);
  if (options.teamReviewBridge) {
    const origin = new URL(env.manageUrl).origin;
    const scriptUrl = new URL(appPath("/project/annotation-bridge.js"), env.demoUrl).href;
    body = injectViewerScript(body, `<script defer src="${escapeHtml(scriptUrl)}" data-review-origin="${escapeHtml(origin)}"></script>`);
  }
  if (options.prdMode) body = withPrdViewerMode(body, options.prdMode, options.knownPrd);
  const response = new NextResponse(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
    },
  });
  return options.visitorId ? attachVisitorCookie(response, options.visitorId) : response;
}

export function assetContentType(assetPath: string) {
  const extension = assetPath.toLowerCase().split(".").pop() ?? "";
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8",
    htm: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    mjs: "text/javascript; charset=utf-8",
    json: "application/json; charset=utf-8",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    eot: "application/vnd.ms-fontobject",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    pdf: "application/pdf",
    xml: "application/xml; charset=utf-8",
    txt: "text/plain; charset=utf-8",
  };
  return types[extension] ?? "application/octet-stream";
}

export function prototypeAssetResponse(
  content: Uint8Array, assetPath: string, visitorId?: string, annotationVersion?: number, annotationScope?: string,
  prdMode?: PrdViewerMode,
) {
  let body: BodyInit = Buffer.from(content);
  if ((annotationVersion !== undefined || prdMode) && /\.html?$/i.test(assetPath)) {
    try {
      const html = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
      const annotated = withAnnotationToolbar(html, annotationVersion, annotationScope);
      const transformed = prdMode ? withPrdViewerMode(annotated, prdMode) : annotated;
      if (transformed !== html) body = transformed;
    } catch {
      // Serve the original bytes for content that cannot be safely decoded.
    }
  }
  const response = new NextResponse(body, {
    headers: {
      "content-type": assetContentType(assetPath),
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
    },
  });
  return visitorId ? attachVisitorCookie(response, visitorId) : response;
}

export function viewerMessagePage(input: {
  title: string;
  message: string;
  code?: number;
  passwordForm?: boolean;
  error?: string;
}) {
  const logoUrl = escapeHtml(urlUnderBase(env.demoUrl, platformLogoPath));
  const error = input.error ? `<div class="error">${escapeHtml(input.error)}</div>` : "";
  const form = input.passwordForm
    ? `<form method="post"><label for="share-password">访问密码</label><div class="row"><input id="share-password" name="password" type="password" autofocus required maxlength="64" placeholder="请输入分享密码"><button type="submit">访问原型</button></div></form>`
    : `<a href="${escapeHtml(urlUnderBase(env.manageUrl, "/projects"))}">返回原型中心</a>`;
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.title)}</title><link rel="icon" type="image/png" href="${logoUrl}"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;color:#223355;background:#f5f7fa;font:14px "Microsoft YaHei",sans-serif}.box{width:min(460px,100%);padding:32px;border:1px solid #dde1eb;border-radius:8px;background:#fff}.mark{display:block;width:44px;height:44px;object-fit:contain;margin-bottom:24px}h1{margin:0 0 10px;color:#081126;font-size:22px}p{margin:0 0 24px;color:#6b7a99;line-height:1.7}label{display:block;margin-bottom:8px}.row{display:grid;grid-template-columns:1fr auto;gap:8px}input{height:40px;padding:0 10px;border:1px solid #dde1eb;border-radius:4px;outline:none}input:focus{border-color:#3388ff;box-shadow:0 0 0 2px #d6edff}button,a{height:40px;display:inline-flex;align-items:center;justify-content:center;padding:0 18px;color:#fff;border:0;border-radius:4px;background:#3388ff;text-decoration:none;cursor:pointer}.error{margin-bottom:12px;color:#ff4433}</style></head><body><main class="box"><img class="mark" src="${logoUrl}" alt="" width="44" height="44"><h1>${escapeHtml(input.title)}</h1><p>${escapeHtml(input.message)}</p>${error}${form}</main></body></html>`;
  return new NextResponse(html, {
    status: input.code ?? 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
