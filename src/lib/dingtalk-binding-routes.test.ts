import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as bind } from "@/app/api/dingtalk/bind/route";
import { GET as callback } from "@/app/api/dingtalk/callback/route";
import { POST as unbind } from "@/app/api/dingtalk/unbind/route";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { loadDingTalkCredentials } from "@/lib/dingtalk-config";
import { SESSION_COOKIE } from "@/lib/session";

vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, isDemoMode: false };
});
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/dingtalk-config", () => ({ loadDingTalkCredentials: vi.fn() }));

const base = "https://example.com/manage";
const userId = "00000000-0000-4000-8000-000000000001";
const user = { id: userId } as NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
const baseHeaders = { host: "example.com", origin: "https://example.com" };
const session = `${SESSION_COOKIE}=signed-example-session`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadDingTalkCredentials).mockResolvedValue({ clientId: "ding_app", clientSecret: "example_secret", agentId: "123456789", loginEnabled: false });
  vi.stubEnv("MANAGE_URL", base);
  vi.stubEnv("SESSION_SIGNING_SECRET", "test_only_session_key_00000000000000000000");
  vi.mocked(getCurrentUser).mockResolvedValue(user);
  vi.mocked(query).mockResolvedValue({ rows: [], rowCount: 0, command: "", fields: [], oid: 0 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function bindingRequest(action: "bind" | "unbind", headers = baseHeaders) {
  return new NextRequest(`${base}/api/dingtalk/${action}`, {
    method: "POST", headers: { ...headers, cookie: session },
  });
}

async function startBinding() {
  const redirect = await bind(bindingRequest("bind"));
  const state = new URL(redirect.headers.get("location")!).searchParams.get("state")!;
  const setCookie = redirect.headers.get("set-cookie")!;
  return {
    redirect, state, setCookie, cookie: setCookie.split(";", 1)[0],
  };
}

describe("钉钉绑定路由", () => {
  it("跨域 POST 无法发起绑定或解除绑定", async () => {
    const foreign = { ...baseHeaders, origin: "https://preview.example.com" };
    expect((await bind(bindingRequest("bind", foreign))).status).toBe(403);
    expect((await unbind(bindingRequest("unbind", foreign))).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it("必须登录才能绑定或解除绑定", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const response = await bind(bindingRequest("bind"));
    expect(response.headers.get("location")).toBe(`${base}/login`);
    expect((await unbind(bindingRequest("unbind"))).headers.get("location")).toBe(`${base}/login`);
    expect(query).not.toHaveBeenCalled();
  });

  it("消费回调 cookie，并只保存从钉钉确认的企业身份", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ accessToken: "one_time_user_token" }))
      .mockResolvedValueOnce(Response.json({ nick: "小丁", unionId: "union-id" }))
      .mockResolvedValueOnce(Response.json({ accessToken: "app_token", expireIn: 7200 }))
      .mockResolvedValueOnce(Response.json({ errcode: 0, result: { contact_type: 0, userid: "ding-user" } }));
    vi.stubGlobal("fetch", fetch);
    const { redirect, state, setCookie, cookie } = await startBinding();
    expect(redirect.status).toBe(303);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Path=/manage/api/dingtalk");
    expect(setCookie).toContain("SameSite=lax");
    vi.mocked(query).mockResolvedValueOnce({ rows: [{ user_id: userId }], rowCount: 1, command: "INSERT", fields: [], oid: 0 });
    const url = `${base}/api/dingtalk/callback?state=${encodeURIComponent(state)}&authCode=authorized-code`;
    const completed = await callback(new NextRequest(url, { headers: { host: "example.com", cookie: `${session}; ${cookie}` } }));
    expect(completed.headers.get("location")).toBe(`${base}/profile?dingtalk=bound`);
    expect(completed.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(vi.mocked(query).mock.calls.at(-1)?.[1]).toEqual([userId, "ding-user", "union-id", "小丁"]);

    const replayed = await callback(new NextRequest(url, { headers: { host: "example.com", cookie: session } }));
    expect(replayed.headers.get("location")).toBe(`${base}/profile?dingtalk=invalid`);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("取消授权时消费 cookie 并避免调用钉钉和更新绑定", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetch);
    const { state, cookie } = await startBinding();
    const url = `${base}/api/dingtalk/callback?state=${encodeURIComponent(state)}&error=access_denied`;
    const response = await callback(new NextRequest(url, { headers: { host: "example.com", cookie: `${session}; ${cookie}` } }));

    expect(response.headers.get("location")).toBe(`${base}/profile?dingtalk=cancelled`);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(fetch).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("解绑只删除当前登录用户自己的绑定", async () => {
    vi.mocked(query).mockResolvedValueOnce({ rows: [{ allowed: true }], rowCount: 1, command: "SELECT", fields: [], oid: 0 });
    const response = await unbind(bindingRequest("unbind"));
    expect(response.headers.get("location")).toBe(`${base}/profile?dingtalk=unbound`);
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/delete from user_dingtalk_bindings where user_id = \$1/i), [userId]);
  });

  it("只有钉钉登录方式时不能解除绑定", async () => {
    vi.mocked(query).mockResolvedValueOnce({ rows: [{ allowed: false }], rowCount: 1, command: "SELECT", fields: [], oid: 0 });
    const response = await unbind(bindingRequest("unbind"));
    expect(response.headers.get("location")).toBe(`${base}/profile?dingtalk=password_required`);
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/password_hash is not null/i), [userId]);
  });
});
