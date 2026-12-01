import { setTimeout } from "node:timers/promises";

export class PlatformError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = "REQUEST_FAILED",
    readonly currentVersion?: number,
    readonly documentId?: string,
  ) {
    super(message);
  }
}

export function createPlatformClient(baseUrl: string, token: string, fetcher = fetch) {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error("请检查 OXYGEN_MCP_URL 是否为有效的平台地址。");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && loopback)) {
    throw new Error("平台连接必须使用 HTTPS。");
  }
  if (base.username || base.password || base.search || base.hash) throw new Error("平台地址含有无效的配置。");
  if (!token.trim()) throw new Error("请在平台复制包含 OXYGEN_MCP_TOKEN 的 MCP 配置。");
  const api = `${base.href.replace(/\/+$/, "")}/api/mcp`;

  async function request<T>(endpoint: string, form?: FormData, signal?: AbortSignal): Promise<T> {
    let attempt = 0;
    for (;;) {
      try {
        const timeout = AbortSignal.timeout(form ? 60_000 : 10_000);
        const response = await fetcher(`${api}${endpoint}`, {
          method: form ? "POST" : "GET",
          headers: { authorization: `Bearer ${token}`, accept: "application/json" },
          body: form,
          redirect: "error",
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new PlatformError(
            typeof payload?.message === "string" ? payload.message : `平台接口返回 HTTP ${response.status}。`,
            response.status,
            typeof payload?.code === "string" ? payload.code : undefined,
            Number.isInteger(payload?.currentVersion) ? payload.currentVersion : undefined,
            typeof payload?.documentId === "string" ? payload.documentId : undefined,
          );
        }
        if (!payload || typeof payload !== "object") {
          throw new PlatformError("平台接口返回了无法解析的结果。", 502);
        }
        return payload;
      } catch (error) {
        const temporary = !(error instanceof PlatformError) || [502, 503, 504].includes(error.status);
        if (signal?.aborted || !temporary || attempt > 0) {
          if (error instanceof PlatformError) throw error;
          throw new PlatformError("无法连接氧屋产品托管平台，请检查平台地址、证书和网络。", 503);
        }
        attempt += 1;
        await setTimeout(500, undefined, { signal });
      }
    }
  }

  return { request };
}
