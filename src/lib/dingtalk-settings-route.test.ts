import { beforeEach, expect, it, vi } from "vitest";
import { POST, PUT } from "@/app/api/admin/dingtalk/route";
import { getCurrentUser } from "@/lib/auth";
import { loadDingTalkCredentials, saveDingTalkSettings } from "@/lib/dingtalk-config";
import { testDingTalkConnection } from "@/lib/dingtalk";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/env", () => ({ isDemoMode: false }));
vi.mock("@/lib/security", () => ({ rejectInvalidOrigin: vi.fn() }));
vi.mock("@/lib/dingtalk-config", () => ({ loadDingTalkCredentials: vi.fn(), saveDingTalkSettings: vi.fn() }));
vi.mock("@/lib/dingtalk", () => ({ testDingTalkConnection: vi.fn(), DingTalkError: Error }));

const user = { role: "super_admin" } as NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
const settings = { clientId: "ding123", agentId: "42" };
const secret = "test-only-credential";

function input(body: object) {
  return new Request("https://example.test/api/admin/dingtalk",
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue(user);
  vi.mocked(saveDingTalkSettings).mockResolvedValue(true);
});

it("只允许超级管理员配置钉钉，并且保存结果不返回凭据", async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce({ ...user, role: "admin" });
  expect((await PUT(input({ ...settings, clientSecret: secret }))).status).toBe(403);
  expect(saveDingTalkSettings).not.toHaveBeenCalled();
  const response = await PUT(input({ ...settings, clientSecret: secret, loginEnabled: true }));
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain(secret);
  expect(saveDingTalkSettings).toHaveBeenCalledWith({ ...settings, clientSecret: secret, loginEnabled: true });
});

it("测试已保存的密钥时核对 Client ID，且不修改配置", async () => {
  vi.mocked(loadDingTalkCredentials).mockResolvedValue({ ...settings, clientSecret: secret, loginEnabled: false });
  expect((await POST(input(settings))).status).toBe(200);
  expect(testDingTalkConnection).toHaveBeenCalledWith({ clientId: settings.clientId, clientSecret: secret });
  expect((await POST(input({ ...settings, clientId: "another-app" }))).status).toBe(400);
  expect((await PUT(input({ ...settings, clientId: "another-app" }))).status).toBe(400);
  expect(saveDingTalkSettings).not.toHaveBeenCalled();
});
