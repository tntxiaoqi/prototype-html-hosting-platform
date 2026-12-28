import { NextResponse, type NextRequest } from "next/server";
import { withBasePath } from "@/lib/app-path";

function preserveVersionHistoryLink(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete("x-prototype-history-return-to");
  const { pathname, searchParams } = request.nextUrl;
  if (/^\/notifications\/access\/[0-9a-f-]{36}$/.test(pathname)) {
    headers.set("x-prototype-history-return-to", withBasePath(pathname));
  }
  if (/^\/(?:admin\/)?projects\/[a-z0-9-]{1,80}\/versions$/.test(pathname)) {
    const version = searchParams.get("version");
    if (version && /^[1-9]\d{0,9}$/.test(version)) {
      headers.set("x-prototype-history-return-to", `${withBasePath(pathname)}?version=${version}`);
    } else {
      const lockRequest = searchParams.get("lockRequest");
      if (lockRequest && /^[0-9a-f-]{36}$/.test(lockRequest)) {
        headers.set("x-prototype-history-return-to", `${withBasePath(pathname)}?lockRequest=${lockRequest}`);
      }
    }
  }
  const response = NextResponse.next({ request: { headers } });
  if (/^\/projects\/[^/]+\/review\/?$/.test(pathname)) {
    const configuredViewer = process.env.DEMO_URL ?? process.env.NEXT_PUBLIC_DEMO_URL;
    const viewer = configuredViewer ? new URL(configuredViewer) : null;
    if (viewer && ["http:", "https:"].includes(viewer.protocol)) {
      response.headers.set("Content-Security-Policy", "frame-src " + viewer.origin + "; frame-ancestors 'none'");
    }
  }
  return response;
}

export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    const host = request.headers.get("host")?.split(":")[0];
    const manageUrl = process.env.MANAGE_URL ?? process.env.NEXT_PUBLIC_MANAGE_URL;
    const demoUrl = process.env.DEMO_URL ?? process.env.NEXT_PUBLIC_DEMO_URL;
    const manageHost = manageUrl
      ? new URL(manageUrl).hostname
      : "prototype-demo.example.com";
    const demoHost = demoUrl
      ? new URL(demoUrl).hostname
      : "prototype-demo.example.com";
    const isViewerPath =
      request.nextUrl.pathname.startsWith("/project/") ||
      request.nextUrl.pathname.startsWith("/share/") ||
      request.nextUrl.pathname.startsWith("/version-viewer/");

    if (manageHost !== demoHost && host === manageHost && isViewerPath) {
      const target = request.nextUrl.clone();
      target.host = demoHost;
      return NextResponse.redirect(target);
    }
    if (manageHost !== demoHost && host === demoHost && !isViewerPath && !request.nextUrl.pathname.startsWith("/_next/")) {
      const target = request.nextUrl.clone();
      target.host = manageHost;
      return NextResponse.redirect(target);
    }
  }
  return preserveVersionHistoryLink(request);
}

export const config = {
  matcher: [
    "/version-viewer/:path*",
    "/((?!api/projects(?:/[^/]+/file)?/?$|api/mcp/projects(?:/[^/]+)?/?$|api/templates(?:/[^/]+/file)?/?$|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
