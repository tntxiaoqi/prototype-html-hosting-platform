import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, getCurrentUser, rejectInvalidOrigin } = vi.hoisted(() => ({
  query: vi.fn(), getCurrentUser: vi.fn(), rejectInvalidOrigin: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ query }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/security", () => ({ rejectInvalidOrigin }));
vi.mock("@/lib/env", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/env")>()), isDemoMode: false }));

const { GET, PATCH } = await import("@/app/api/notifications/route");
const { PATCH: PATCH_ONE } = await import("@/app/api/notifications/[id]/route");
const noticeId = "11111111-1111-4111-8111-111111111111";
const notice = {
  id: noticeId, project_id: "project-1", version: 3, project_name: "价格原型",
  title: "原型已更新", summary: "价格原型已发布 V3", read_at: null,
  created_at: new Date("2026-01-01T00:00:00Z"), viewer_url: "/projects/project-1/versions?version=3",
};

function markOne(id = noticeId) {
  return PATCH_ONE(new Request("http://localhost/api/notifications/" + id, { method: "PATCH" }), { params: Promise.resolve({ id }) });
}

beforeEach(() => {
  query.mockReset();
  getCurrentUser.mockReset().mockResolvedValue({ id: "user-1" });
  rejectInvalidOrigin.mockReset().mockReturnValue(null);
});

describe("站内信", () => {
  it("返回当前用户的未读数和版本链接", async () => {
    query.mockResolvedValueOnce({ rows: [notice] });
    query.mockResolvedValueOnce({ rows: [{ unread_count: "1" }] });
    const response = await GET(new Request("http://localhost/api/notifications"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      notifications: [{ id: noticeId, projectId: "project-1", version: 3, projectName: "价格原型", title: "原型已更新", summary: "价格原型已发布 V3", readAt: null, createdAt: "2026-01-01T00:00:00.000Z", viewerUrl: "/projects/project-1/versions?version=3" }],
      unreadCount: 1, nextCursor: null,
    });
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("where user_id = $1"), ["user-1", 51, null]);
  });

  it("只允许当前用户标记消息并支持全部已读", async () => {
    query.mockResolvedValue({ rowCount: 1, rows: [] });
    expect((await markOne()).status).toBe(200);
    expect((await markOne()).status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("where id = $1 and user_id = $2"), [noticeId, "user-1"]);
    expect((await PATCH(new Request("http://localhost/api/notifications", { method: "PATCH", body: JSON.stringify({ all: true }), headers: { "content-type": "application/json" } }))).status).toBe(200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("update user_notifications set read_at = clock_timestamp() where user_id = $1 and read_at is null"), ["user-1"]);
  });

  it("验证游标、限制分页并支持只读取未读数", async () => {
    expect((await GET(new Request("http://localhost/api/notifications?limit=1.5"))).status).toBe(400);
    expect((await GET(new Request("http://localhost/api/notifications?cursor=invalid"))).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValueOnce({ rows: [notice, { ...notice, id: "other-notice" }] })
      .mockResolvedValueOnce({ rows: [{ unread_count: "2" }] });
    const page = await GET(new Request("http://localhost/api/notifications?limit=1&cursor=" + noticeId));
    expect(await page.json()).toMatchObject({ notifications: [{ id: noticeId }], nextCursor: noticeId, unreadCount: 2 });
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("where id = $3 and user_id = $1"), ["user-1", 2, noticeId]);
    query.mockClear().mockResolvedValueOnce({ rows: [{ unread_count: "2" }] });
    const count = await GET(new Request("http://localhost/api/notifications?limit=0"));
    expect(await count.json()).toEqual({ notifications: [], unreadCount: 2, nextCursor: null });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("其他用户的消息与不存在的消息均返回 404", async () => {
    expect((await markOne("invalid")).status).toBe(404);
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    expect((await markOne()).status).toBe(404);
    expect(query).toHaveBeenCalledOnce();
  });

  it("未登录时拒绝读取或修改", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/api/notifications"))).status).toBe(401);
    expect((await markOne()).status).toBe(401);
  });
});
