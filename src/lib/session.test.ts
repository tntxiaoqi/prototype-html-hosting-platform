import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("登录会话", () => {
  it.each([
    ["http://192.168.0.56:3100/manage", "true", undefined, false],
    ["http://192.168.0.56:3100/manage", undefined, undefined, true],
    ["http://192.168.0.56:3100/manage", "true", ".example.com", true],
    ["https://192.168.0.56:3100/manage", "true", undefined, true],
    ["http://192.168.example.com/manage", "true", undefined, true],
  ])("管理端地址 %s 在本地 HTTP 开关为 %s、Cookie 域为 %s 时保留正确的 Secure 属性", async (url, allowHttp, domain, secure) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MANAGE_URL", url);
    vi.stubEnv("ALLOW_LAN_HTTP_AUTH", allowHttp);
    vi.stubEnv("AUTH_COOKIE_DOMAIN", domain);
    vi.resetModules();
    const { sessionCookieOptions } = await import("@/lib/session");
    expect(sessionCookieOptions().secure).toBe(secure);
  });

  it("会话同时绑定用户和密码版本", async () => {
    vi.stubEnv("SESSION_SIGNING_SECRET", "test-session-signing-secret-32-characters");
    vi.resetModules();
    const { createSessionToken, verifySessionToken } = await import("@/lib/session");
    const token = await createSessionToken("user-1", 4);
    await expect(verifySessionToken(token)).resolves.toEqual({
      userId: "user-1",
      sessionVersion: 4,
    });
  });
});
