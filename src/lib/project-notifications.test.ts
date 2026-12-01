import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, transactionQuery, configured, send, canView, emailConfigured, sendEmail } = vi.hoisted(() => ({
  query: vi.fn(),
  transactionQuery: vi.fn(),
  configured: vi.fn(),
  send: vi.fn(),
  canView: vi.fn(),
  emailConfigured: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query,
  withTransaction: (work: (client: { query: typeof transactionQuery }) => unknown) =>
    work({ query: transactionQuery }),
}));
vi.mock("@/lib/project-permission", () => ({ canViewProject: canView }));
vi.mock("@/lib/notification-email", () => ({
  isNotificationEmailConfigured: emailConfigured,
  sendProjectUpdateEmail: sendEmail,
  NotificationEmailError: class extends Error {
    constructor(readonly retryable: boolean) { super("SMTP test error"); }
  },
}));
vi.mock("@/lib/dingtalk", () => ({
  dingTalkManageUrl: (pathname: string) => new URL(`https://prototypes.example/manage${pathname}`),
  isDingTalkConfigured: configured,
  sendDingTalkUpdate: send,
  DingTalkError: class extends Error {
    constructor(message: string, readonly retryable: boolean) {
      super(message);
    }
  },
}));

const projectId = "3b652fe2-b017-42bc-b625-93a86b5c772f";
const userId = "3999fc30-d8f2-4dcd-a984-ab2153581500";
const claimToken = "e8c0a3d1-a156-4edd-8cb5-5a612d5730fc";

function claim(attempts = 1) {
  query.mockResolvedValueOnce({ rows: [{
    project_id: projectId, version: 4, user_id: userId, project_name: "更新前的原型名称",
    claim_token: claimToken, status: "running", attempts,
  }] });
}

function authorizedRecipient() {
  transactionQuery
    .mockResolvedValueOnce({ rows: [{ id: userId, role: "user", department_id: "department" }] })
    .mockResolvedValueOnce({ rows: [{ owner_id: "other-user", department_id: "department" }] })
    .mockResolvedValueOnce({ rows: [{ address: "ding-user" }] });
}

async function processOne(request?: typeof fetch, channel?: "email") {
  const { processNextProjectNotification, processNextProjectEmail } = await import("@/lib/project-notifications");
  return channel === "email" ? processNextProjectEmail() : processNextProjectNotification(request);
}

beforeEach(() => {
  query.mockReset().mockResolvedValue({ rows: [] });
  transactionQuery.mockReset().mockResolvedValue({ rows: [] });
  configured.mockReset().mockReturnValue(true);
  send.mockReset();
  canView.mockReset().mockResolvedValue(true);
  emailConfigured.mockReset().mockReturnValue(true);
  sendEmail.mockReset().mockResolvedValue(undefined);
});

describe("原型更新通知", () => {
  it("钉钉配置不可用时保留原有任务", async () => {
    configured.mockReturnValue(false);
    expect(await processOne()).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it("发送原始版本和管理端历史链接", async () => {
    claim();
    authorizedRecipient();
    authorizedRecipient();
    send.mockImplementationOnce((_recipient, _message, dispatch) => dispatch("https://api.dingtalk.com/v1.0/test"));
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));

    expect(await processOne(request)).toBe(true);
    expect(send).toHaveBeenCalledWith("ding-user", {
      projectName: "更新前的原型名称",
      version: 4,
      url: `https://prototypes.example/manage/projects/${projectId}/versions?version=4`,
    }, expect.any(Function), request);
    expect(request).toHaveBeenCalledOnce();
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, "sent", null, "dingtalk"]);
  });

  it("发送前已经失去项目访问权的用户不会收到通知", async () => {
    claim();
    authorizedRecipient();
    canView.mockResolvedValueOnce(false);

    expect(await processOne()).toBe(true);
    expect(send).not.toHaveBeenCalled();
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, "skipped", null, "dingtalk"]);
  });

  it("在供应商请求前重新核验已取消关注或解绑的用户", async () => {
    claim();
    authorizedRecipient();
    send.mockImplementationOnce((_recipient, _message, dispatch) => dispatch("https://api.dingtalk.com/v1.0/test"));
    const request = vi.fn<typeof fetch>();

    expect(await processOne(request)).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, "skipped", null, "dingtalk"]);
  });

  it.each([ [1, "queued", 20], [3, "failed", null] ] as const)(
    "将第 %i 次可重试失败记录为 %s",
    async (attempts, status, delay) => {
      const { DingTalkError } = await import("@/lib/dingtalk");
      claim(attempts);
      authorizedRecipient();
      send.mockRejectedValueOnce(new DingTalkError("服务暂时不可用", true));

      expect(await processOne()).toBe(true);
      expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, status, delay, "dingtalk"]);
    },
  );

  it("SMTP 待配置时不领取邮件任务", async () => {
    emailConfigured.mockReturnValue(false);
    expect(await processOne(undefined, "email")).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it("为当前邮箱单独发送对应版本的通知", async () => {
    claim();
    transactionQuery.mockResolvedValueOnce({ rows: [{ id: userId, role: "user", department_id: "department" }] })
      .mockResolvedValueOnce({ rows: [{ owner_id: "other-user", department_id: "department" }] })
      .mockResolvedValueOnce({ rows: [{ address: "subscriber@example.com" }] });
    expect(await processOne(undefined, "email")).toBe(true);
    expect(transactionQuery).toHaveBeenLastCalledWith(expect.stringContaining("notification_email_changed_at"), [projectId, 4, userId, claimToken, "email"]);
    expect(sendEmail).toHaveBeenCalledWith("subscriber@example.com", {
      projectName: "更新前的原型名称", version: 4,
      url: `https://prototypes.example/manage/projects/${projectId}/versions?version=4`,
    });
    expect(send).not.toHaveBeenCalled();
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, "sent", null, "email"]);
  });

  it("原邮箱失效或关注已取消时跳过邮件", async () => {
    claim();
    transactionQuery.mockResolvedValueOnce({ rows: [{ id: userId, role: "user", department_id: "department" }] })
      .mockResolvedValueOnce({ rows: [{ owner_id: "other-user", department_id: "department" }] });
    expect(await processOne(undefined, "email")).toBe(true);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, "skipped", null, "email"]);
  });

  it("邮件投递遇到 SMTP 暂时失败时重新排队", async () => {
    const { NotificationEmailError } = await import("@/lib/notification-email");
    claim();
    transactionQuery.mockResolvedValueOnce({ rows: [{ id: userId, role: "user", department_id: "department" }] })
      .mockResolvedValueOnce({ rows: [{ owner_id: "other-user", department_id: "department" }] })
      .mockResolvedValueOnce({ rows: [{ address: "subscriber@example.com" }] });
    sendEmail.mockRejectedValueOnce(new NotificationEmailError(true));
    expect(await processOne(undefined, "email")).toBe(true);
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [projectId, 4, userId, claimToken, "queued", 20, "email"]);
  });
});
