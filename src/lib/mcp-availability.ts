import { env, isDemoMode } from "@/lib/env";

export function isMcpAvailable(manageUrl: string, viewerUrl: string, hasDatabase: boolean) {
  if (!hasDatabase) return false;
  try {
    const manage = new URL(manageUrl);
    const viewer = new URL(viewerUrl);
    return manage.protocol === "https:" && viewer.protocol === "https:" && manage.origin !== viewer.origin;
  } catch {
    return false;
  }
}

export const mcpAvailable = isMcpAvailable(env.manageUrl, env.demoUrl, Boolean(env.databaseUrl) && !isDemoMode);

export function isMcpHttpsRequest(request: Request) {
  const url = new URL(request.url);
  const manage = new URL(env.manageUrl);
  return (request.headers.get("host") ?? url.host) === manage.host
    && (request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1)) === "https";
}
