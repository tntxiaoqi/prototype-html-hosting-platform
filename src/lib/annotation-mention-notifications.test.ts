import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";

const { databaseUrl, getCurrentUser } = vi.hoisted(() => {
  const databaseUrl = process.env.ANNOTATION_TEST_DATABASE_URL;
  if (databaseUrl) {
    process.env.DATABASE_URL = databaseUrl;
    process.env.DEMO_MODE = "false";
    process.env.MANAGE_URL = "https://manage.test/platform";
    process.env.SESSION_SIGNING_SECRET = "annotation-test-secret-never-used-in-production";
  }
  return { databaseUrl, getCurrentUser: vi.fn() };
});

vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/dingtalk-config", () => ({
  loadDingTalkCredentials: async () => ({ clientId: "test-client", clientSecret: "test-secret", agentId: "42" }),
}));

const { query, getPool } = await import("@/lib/db");
const { listAnnotationMentionCandidates, saveProjectAnnotation } = await import("@/lib/project-annotations");
const { listUserNotifications } = await import("@/lib/user-notifications");
const { processNextAnnotationMention } = await import("@/lib/annotation-mention-notifications");

// Use an isolated database with the current migrations applied.
it.skipIf(!databaseUrl)("saves mentions and retries DingTalk delivery without duplicating inbox entries", async () => {
  const department = randomUUID();
  const authorId = randomUUID();
  const projectId = randomUUID();
  const annotationId = randomUUID();
  const recipients = [
    { id: randomUUID(), name: "数据经理", binding: "ding-data" },
    { id: randomUUID(), name: "设计经理", binding: "ding-design" },
    { id: randomUUID(), name: "产品经理", binding: null },
  ];
  const [data, design, product] = recipients;
  const recipientsByName = new Map(recipients.map((user) => [user.name, user]));
  const delivered: unknown[] = [];
  const request: typeof fetch = async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path === "/v1.0/oauth2/accessToken") return Response.json({ accessToken: "test-token", expireIn: 7200 });
    expect(path).toBe("/topapi/message/corpconversation/asyncsend_v2");
    delivered.push(JSON.parse(String(options?.body)));
    return Response.json(delivered.length === 1 ? { errcode: -1 } : { errcode: 0, task_id: 123 });
  };

  function save(names: string[], revision?: number) {
    const text = names.map((name) => "@" + name).join(" ");
    const mentions = names.map((name, index) => ({
      userId: recipientsByName.get(name)!.id, name, start: index * 6, end: index * 6 + 5,
    }));
    const form = new FormData();
    form.set("annotation", JSON.stringify({
      id: annotationId, revision, version: 1, text, mentions, anchor: { kind: "viewport", page: "", frame: "" },
    }));
    return saveProjectAnnotation(projectId, new Request("https://manage.test", {
      method: revision ? "PATCH" : "POST", body: form,
    }), revision ? annotationId : undefined);
  }

  try {
    await query("insert into departments (id, name) values ($1::uuid, $1::uuid::text)", [department]);
    for (const { id, name } of [...recipients, { id: authorId, name: "作者" }]) {
      await query("insert into users (id, account, password_hash, name, department_id) values ($1::uuid, $1::uuid::text, 'test', $2, $3)", [id, name, department]);
    }
    await query(
      `insert into projects (id, public_code, share_code, name, owner_id, department_id, html_path, file_size, source_kind, source_name)
       values ($1, $2, $2, '测试项目', $3, $4, 'index.html', 1, 'html', 'index.html')`,
      [projectId, projectId, authorId, department],
    );
    for (const { id, name, binding } of [data, design]) {
      await query(
        "insert into user_dingtalk_bindings (user_id, ding_user_id, ding_union_id, display_name) values ($1::uuid, $2, $1::uuid::text, $3)",
        [id, binding, name],
      );
    }
    getCurrentUser.mockResolvedValue({ id: authorId, name: "作者", role: "user", departmentId: department });
    expect((await listAnnotationMentionCandidates(projectId, "据经理")).map(({ id }) => id)).toEqual([data.id]);

    const saved = await Promise.all([save([data.name, data.name]), save([data.name, data.name])]);
    expect(saved.map(({ id }) => id)).toEqual([annotationId, annotationId]);
    expect((await listUserNotifications(data.id)).unreadCount).toBe(1);
    const edits = await Promise.allSettled([
      save([data.name, design.name, product.name], 1), save([data.name, design.name, product.name], 1),
    ]);
    expect(edits.filter((edit) => edit.status === "fulfilled")).toHaveLength(1);
    expect(edits.find((edit) => edit.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    await save([design.name, product.name], 2);
    await save([data.name, design.name, product.name], 3);
    expect((await listUserNotifications(data.id)).unreadCount).toBe(1);
    expect((await listUserNotifications(design.id)).unreadCount).toBe(1);
    expect((await listUserNotifications(product.id)).unreadCount).toBe(1);
    await query("delete from user_dingtalk_bindings where user_id = $1", [design.id]);

    expect(await processNextAnnotationMention(request)).toBe(true);
    expect(await processNextAnnotationMention(request)).toBe(true);
    expect(await processNextAnnotationMention(request)).toBe(false);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      userid_list: "ding-data", msg: { action_card: {
        title: "你在批注中被提及", single_url: "https://manage.test/platform/projects/" + projectId + "/review?version=1&annotation=" + annotationId,
      } },
    });
    await query(`update annotation_mention_dingtalk_jobs jobs set available_at = now()
      from user_notifications n where jobs.notification_id = n.id and n.project_id = $1 and jobs.status = 'queued'`, [projectId]);
    expect(await processNextAnnotationMention(request)).toBe(true);
    expect(delivered).toHaveLength(2);
    const { rows } = await query(
      `select n.user_id, jobs.status, jobs.attempts from annotation_mention_dingtalk_jobs jobs
       join user_notifications n on n.id = jobs.notification_id where n.project_id = $1`,
      [projectId],
    );
    expect(rows).toEqual(expect.arrayContaining([
      { user_id: data.id, status: "sent", attempts: 2 },
      { user_id: design.id, status: "skipped", attempts: 1 },
    ]));
    expect(rows).toHaveLength(2);
  } finally {
    try {
      await query("delete from projects where id = $1", [projectId]);
      await query("delete from users where department_id = $1", [department]);
      await query("delete from departments where id = $1", [department]);
    } finally {
      await getPool().end();
    }
  }
});
