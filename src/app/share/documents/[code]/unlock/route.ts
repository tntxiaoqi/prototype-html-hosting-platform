import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { withBasePath } from "@/lib/app-path";
import { env } from "@/lib/env";
import {
  documentShareCookie, documentShareGrantScope, documentShareStatus, getSharedDocument, verifyDocumentSharePassword,
} from "@/lib/project-document-shares";
import { documentSharePath } from "@/lib/project-document-share-types";
import { getClientIp, rejectInvalidViewerOrigin } from "@/lib/security";
import { createShareGrant } from "@/lib/share-session";
import { readUploadForm } from "@/lib/upload-form";
import { attachVisitorCookie } from "@/lib/viewer-response";
import { resolveVisitorId, VISITOR_COOKIE } from "@/lib/visitor-session";

function redirectToDocument(destination: URL) {
  return NextResponse.redirect(destination, { status: 303, headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const originError = rejectInvalidViewerOrigin(request);
  if (originError) return originError;
  const { code } = await params;
  const doc = await getSharedDocument(code);
  if (!doc) return new Response(null, { status: 404, headers: { "cache-control": "private, no-store" } });
  const path = withBasePath(documentSharePath(code));
  const destination = new URL(path, env.demoUrl);
  if (documentShareStatus(doc) !== "enabled" || !doc.passwordHash) return redirectToDocument(destination);
  const invalid = () => new Error("访问密码格式无效");
  const form = await readUploadForm(request, 4096, invalid, invalid).catch(() => null);
  const value = form?.get("password");
  const password = typeof value === "string" && value.length <= 64 ? value : "";
  const result = await verifyDocumentSharePassword(doc, password, getClientIp(request));
  if (result === "limited") {
    return new Response("尝试次数过多，请 15 分钟后再试。", {
      status: 429,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
  if (result === "invalid") {
    destination.searchParams.set("error", "password");
    return redirectToDocument(destination);
  }
  const cookieStore = await cookies();
  const visitorId = resolveVisitorId(cookieStore.get(VISITOR_COOKIE)?.value);
  const grant = await createShareGrant(documentShareGrantScope(doc.id), visitorId, doc.shareVersion, doc.expiresAt);
  const response = redirectToDocument(destination);
  response.cookies.set(documentShareCookie(code), grant, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: path.slice(0, -1),
    maxAge: 86400,
  });
  return attachVisitorCookie(response, visitorId);
}
