import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUser, query, rejectInvalidOrigin } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(), query: vi.fn(), rejectInvalidOrigin: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/db", () => ({ query }));
vi.mock("@/lib/env", () => ({ isDemoMode: false }));
vi.mock("@/lib/security", () => ({ rejectInvalidOrigin }));

const { PATCH } = await import("@/app/api/profile/notification-email/route");

function save(body: unknown) {
  return PATCH(new Request("http://localhost/api/profile/notification-email", {
    method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
  }));
}

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue({ id: "current-user" });
  rejectInvalidOrigin.mockReset().mockReturnValue(null);
  query.mockReset();
});

describe("个人资料的通知邮箱", () => {
  it.each([["  person@Example.com  ", "person@example.com"], ["  ", null]])("保存或清空 %s", async (input, email) => {
    query.mockResolvedValueOnce({ rows: [{ notification_email: email }] });
    const response = await save({ email: input });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("where id = $1"), ["current-user", email]);
  });

  it.each(["wrong", "one@example.com,two@example.com", "one@example.com\r\nBCC: two@example.com"])("拒绝不合法地址 %s", async (email) => {
    expect((await save({ email })).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("要求登录并保护请求来源", async () => {
    getCurrentUser.mockResolvedValueOnce(null);
    expect((await save({ email: "person@example.com" })).status).toBe(401);
    rejectInvalidOrigin.mockReturnValueOnce(Response.json({}, { status: 403 }));
    expect((await save({ email: "person@example.com" })).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });
});
