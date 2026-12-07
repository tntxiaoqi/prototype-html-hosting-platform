import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as start } from "@/app/api/auth/dingtalk/start/route";
import { POST as complete } from "@/app/api/auth/dingtalk/complete/route";
import { GET as callback } from "@/app/api/dingtalk/callback/route";
import { getCurrentUser } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import { exchangeDingTalkIdentity } from "@/lib/dingtalk";
import { loadDingTalkCredentials } from "@/lib/dingtalk-config";
import { createSessionToken, SESSION_COOKIE } from "@/lib/session";

vi.mock("@/lib/env", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/env")>(),
  isDemoMode: false,
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("@/lib/dingtalk", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/dingtalk")>(),
  exchangeDingTalkIdentity: vi.fn(),
}));
vi.mock("@/lib/dingtalk-config", () => ({ loadDingTalkCredentials: vi.fn() }));
vi.mock("@/lib/session", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/session")>(),
  createSessionToken: vi.fn(),
}));

const base = "https://example.com/manage";
const userId = "00000000-0000-4000-8000-000000000001";
const departmentId = "00000000-0000-4000-8000-000000000002";
const identity = { dingUserId: "ding-user", dingUnionId: "ding-union", displayName: "小丁" };
const credentials = { clientId: "ding_app", clientSecret: "example_secret", agentId: "123456789", loginEnabled: true };

function result<T>(...rows: T[]) {
  return { rows, rowCount: rows.length, fields: [], command: "", oid: 0 };
}

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1], cookie?: string) {
  const headers = new Headers({ host: "example.com", origin: "https://example.com", cookie: cookie ?? "" });
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
  return new NextRequest(`${base}${path}`, {
    ...init,
    headers,
  });
}

async function begin(returnTo = "/projects/order/versions?version=3") {
  const response = await start(request("/api/auth/dingtalk/start", {
    method: "POST", body: new URLSearchParams({ returnTo }),
  }));
  const state = new URL(response.headers.get("location")!).searchParams.get("state")!;
  const cookie = response.headers.get("set-cookie")!.split(";", 1)[0];
  return { response, cookie, path: `/api/dingtalk/callback?state=${state}` };
}

function submit(cookie: string, input: object) {
  return complete(request("/api/auth/dingtalk/complete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  }, cookie));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MANAGE_URL", base);
  vi.stubEnv("SESSION_SIGNING_SECRET", "test_only_session_key_00000000000000000000");
  vi.mocked(getCurrentUser).mockResolvedValue(null);
  vi.mocked(loadDingTalkCredentials).mockResolvedValue(credentials);
  vi.mocked(exchangeDingTalkIdentity).mockResolvedValue(identity);
  vi.mocked(query).mockResolvedValue(result());
  vi.mocked(createSessionToken).mockResolvedValue("signed-platform-session");
});

afterEach(() => vi.unstubAllEnvs());

it("关闭登录开关时拒绝新授权请求", async () => {
  vi.mocked(loadDingTalkCredentials).mockResolvedValue({ ...credentials, loginEnabled: false });
  const response = await start(request("/api/auth/dingtalk/start", { method: "POST", body: new URLSearchParams() }));
  expect(response.headers.get("location")).toBe(`${base}/login?dingtalk=unavailable`);
  expect(query).not.toHaveBeenCalled();
});

it("已绑定时签发正常会话，返回原页面，并拒绝重复回调", async () => {
  const { response, cookie, path } = await begin();
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toMatch(/^https:\/\/login\.dingtalk\.com\/oauth2\/auth\?/);
  expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  expect(response.headers.get("set-cookie")).toMatch(/^__Host-prototype_dingtalk_login=.*; Path=\/;/);
  const returnTo = `${base}/projects/order/versions?version=3`;
  vi.mocked(query)
    .mockResolvedValueOnce(result({ return_to: returnTo, client_id: credentials.clientId }))
    .mockResolvedValueOnce(result({ id: userId, account: "bound", status: "active", session_version: 3, must_change_password: false }));
  const loggedIn = await callback(request(`${path}&authCode=code`, undefined, cookie));
  expect(loggedIn.headers.get("location")).toBe(returnTo);
  expect(loggedIn.headers.get("set-cookie")).toContain(`${SESSION_COOKIE}=signed-platform-session`);
  expect(createSessionToken).toHaveBeenCalledExactlyOnceWith(userId, 3);

  const replay = await callback(request(`${path}&authCode=code`, undefined, cookie));
  expect(replay.headers.get("location")).toBe(`${base}/login?dingtalk=invalid`);
  expect(exchangeDingTalkIdentity).toHaveBeenCalledTimes(1);
});

it("未绑定时跳转完善信息，不签发平台会话", async () => {
  const { cookie, path } = await begin();
  vi.mocked(query).mockResolvedValueOnce(result({ return_to: `${base}/projects`, client_id: credentials.clientId }));
  const response = await callback(request(`${path}&authCode=code`, undefined, cookie));
  expect(response.headers.get("location")).toBe(`${base}/login/dingtalk/complete`);
  expect(response.headers.get("set-cookie")).toContain("__Host-prototype_dingtalk_onboarding=");
  expect(response.headers.get("set-cookie")).not.toContain(SESSION_COOKIE);
  expect(createSessionToken).not.toHaveBeenCalled();
});

it("授权记录缺失或过期时拒绝回调，不交换授权码", async () => {
  const { cookie, path } = await begin();
  const response = await callback(request(`${path}&authCode=code`, undefined, cookie));
  expect(response.headers.get("location")).toBe(`${base}/login?dingtalk=invalid`);
  expect(query).toHaveBeenLastCalledWith(
    expect.stringMatching(/delete from dingtalk_login_attempts[\s\S]+expires_at > now\(\)/),
    [expect.stringMatching(/^[a-f0-9]{64}$/)],
  );
  expect(exchangeDingTalkIdentity).not.toHaveBeenCalled();
});

it("拒绝外站回跳地址并继续进入工作区", async () => {
  await begin("/\\outside.example/redirect");
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining("insert into dingtalk_login_attempts"), [
    expect.any(String), credentials.clientId, `${base}/projects`, 300,
  ]);
});

it("补资料后在同一事务内建立用户和绑定，手机号采用钉钉返回值", async () => {
  const client = { query: vi.fn() };
  client.query
    .mockResolvedValueOnce(result({
      ding_user_id: identity.dingUserId, ding_union_id: identity.dingUnionId,
      display_name: identity.displayName, mobile: "13800000000", return_to: `${base}/projects`,
    }))
    .mockResolvedValueOnce(result({ id: departmentId }))
    .mockResolvedValueOnce(result({ id: userId, account: "ding_internal", session_version: 1 }))
    .mockResolvedValueOnce(result({ user_id: userId }))
    .mockResolvedValue(result());
  vi.mocked(withTransaction).mockImplementation(async (work) => work(client as never));
  const cookie = `__Host-prototype_dingtalk_onboarding=${"a".repeat(43)}`;
  const response = await submit(cookie, { name: "新用户", departmentId, mobile: "13900000000" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ next: `${base}/projects` });
  expect(client.query.mock.calls[2][1]).toEqual([expect.stringMatching(/^ding_/), "新用户", departmentId, "13800000000"]);
  expect(client.query.mock.calls[3][1]).toEqual([userId, identity.dingUserId, identity.dingUnionId, identity.displayName]);
  expect(response.headers.get("set-cookie")).toContain(`${SESSION_COOKIE}=signed-platform-session`);
});
