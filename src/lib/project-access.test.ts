import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/types";

const databaseUrl = vi.hoisted(() => {
  if (process.env.ACCESS_TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.ACCESS_TEST_DATABASE_URL;
    process.env.DEMO_MODE = "false";
    process.env.MANAGE_URL = "https://manage.test/platform";
    process.env.SESSION_SIGNING_SECRET = "access-test-secret-never-used-in-production";
  }
  return process.env.ACCESS_TEST_DATABASE_URL;
});

vi.mock("@/lib/dingtalk-config", () => ({
  loadDingTalkCredentials: async () => ({ clientId: "test-client", clientSecret: "test-secret", agentId: "42" }),
}));

const { getPool, query, withTransaction } = await import("@/lib/db");
const { accessApprovers } = await import("@/lib/access-notifications");
const { processNextInboxDelivery } = await import("@/lib/inbox-dingtalk");
const { listProjectDirectory } = await import("@/lib/data");
const { canViewProject, canManageProject } = await import("@/lib/project-permission");
const { listFollowedProjects, projectFollowStatus } = await import("@/lib/project-follows");
const { createProjectUpdateNotifications, listUserNotifications } = await import("@/lib/user-notifications");
const { submitAccessRequest, decideAccessRequest, readAccessRequest, listAccessRequests } = await import("@/lib/project-access");

// Run on an isolated, fully migrated PostgreSQL database with no other workers.
it.skipIf(!databaseUrl)("个人授权事务、管理员范围、通知重试与跨部门权限", async () => {
  const root = randomUUID(), dept = randomUUID(), other = randomUUID(), projectId = randomUUID();
  function person(name: string, role: UserProfile["role"], departmentId: string): UserProfile {
    return { id: randomUUID(), name, role, departmentId, departmentName: departmentId, status: "active",
      mustChangePassword: false, tempPasswordExpiresAt: null, account: randomUUID(), createdAt: "", storageQuotaBytes: 0 };
  }
  const owner = person("上传者", "admin", dept);
  const parent = person("上级管理员", "admin", root);
  const direct = person("指定管理员", "admin", other);
  const outside = person("其他管理员", "admin", other);
  const applicant = person("申请人", "user", other);
  const superAdmin = person("超级管理员", "super_admin", root);
  const project = { id: projectId, departmentId: dept, ownerId: owner.id };
  const sent: { userid_list: string; msg: { action_card: { single_url: string } } }[] = [];
  const mockSend: typeof fetch = async (input, init) => {
    if (String(input).includes("/accessToken")) return Response.json({ accessToken: "test-token", expireIn: 7200 });
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(sent.length === 1 ? { errcode: -1 } : { errcode: 0, task_id: 1 });
  };
  try {
    for (const id of [root, dept, other]) {
      await query("insert into departments (id, name, parent_id) values ($1, $2, $3)", [id, id, id === dept ? root : null]);
    }
    for (const user of [owner, parent, direct, outside, applicant, superAdmin]) {
      await query("insert into users (id, name, account, role, department_id, password_hash) values ($1,$2,$3,$4,$5,'test')",
        [user.id, user.name, user.account, user.role, user.departmentId]);
    }
    for (const user of [owner, applicant]) {
      await query("insert into user_dingtalk_bindings (user_id, ding_user_id, ding_union_id, display_name) values ($1,$2,$3,$4)",
        [user.id, user.id, user.id, user.name]);
    }
    await query("insert into admin_department_scopes (admin_id, department_id) values ($1,$2)", [direct.id, dept]);
    await query(`insert into projects (id, public_code, share_code, name, owner_id, department_id, html_path, file_size, source_kind, source_name)
      values ($1,$2,$2,'原型',$3,$4,'index.html',1,'html','index.html')`, [projectId, projectId, owner.id, dept]);
    const directory = () => listProjectDirectory(applicant.id, new Set([other]), new Set());
    const [locked] = await directory();
    expect(locked).toMatchObject({ locked: true, requestStatus: null });
    for (const key of ["publicCode", "shareCode", "htmlPath", "sharePassword", "previewPath"]) expect(locked).not.toHaveProperty(key);
    const submissions = await Promise.allSettled([1, 2].map(() => submitAccessRequest(applicant, projectId, "联合验收")));
    expect(submissions.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    expect(submissions.find((s) => s.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const [request] = await listAccessRequests(owner, projectId);
    expect((await directory())[0]).toMatchObject({ requestStatus: "pending" });
    for (const user of [owner, parent, direct]) expect((await listUserNotifications(user.id)).unreadCount).toBe(1);
    for (const user of [outside, superAdmin]) expect((await listUserNotifications(user.id)).unreadCount).toBe(0);
    await expect(readAccessRequest(outside, request.id)).rejects.toMatchObject({ status: 404 });
    await expect(decideAccessRequest(outside, request.id, "approve", "")).rejects.toMatchObject({ status: 404 });
    expect(await processNextInboxDelivery(mockSend)).toBe(true);
    await query("update inbox_dingtalk_jobs set available_at = now() where status = 'queued'");
    expect(await processNextInboxDelivery(mockSend)).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[1].msg.action_card.single_url).toBe("https://manage.test/platform/notifications/access/" + request.id);

    const decisions = await Promise.allSettled([decideAccessRequest(parent, request.id, "approve", ""),
      decideAccessRequest(owner, request.id, "reject", "请补充")]);
    expect(decisions.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    expect(decisions.find((s) => s.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    expect((await listUserNotifications(applicant.id)).unreadCount).toBe(1);
    expect(await processNextInboxDelivery(mockSend)).toBe(true);
    expect(sent.at(-1)?.userid_list).toBe(applicant.id);
    let grantedId = request.id;
    if ((await readAccessRequest(applicant, request.id)).status === "rejected") {
      grantedId = (await submitAccessRequest(applicant, projectId, "")).id;
      await decideAccessRequest(direct, grantedId, "approve", "");
    }
    expect(await canViewProject(applicant, project)).toBe(true);
    expect(await canManageProject(applicant, project)).toBe(false);
    expect((await directory())[0].locked).toBeFalsy();
    expect(await projectFollowStatus(applicant.id, projectId, true)).toBe(true);
    expect(await listFollowedProjects(applicant)).toEqual([projectId]);
    await withTransaction((client) => createProjectUpdateNotifications(client, projectId, 2, "更新"));
    expect((await listUserNotifications(applicant.id)).notifications[0].title).toBe("原型已更新");
    await query("update projects set deleted_at = now() where id = $1", [projectId]);
    await expect(decideAccessRequest(direct, grantedId, "revoke", "")).rejects.toMatchObject({ status: 404 });
    await query("update projects set deleted_at = null where id = $1", [projectId]);
    await decideAccessRequest(direct, grantedId, "revoke", "");
    expect(await canViewProject(applicant, project)).toBe(false);
    expect(await listFollowedProjects(applicant)).toEqual([]);
    expect((await directory())[0]).toMatchObject({ locked: true, requestStatus: "revoked" });
    expect((await listUserNotifications(applicant.id)).notifications[0].kind).toBe("access_revoked");
    await query("insert into project_collaboration_departments (project_id, department_id) values ($1,$2)", [projectId, other]);
    expect(await canViewProject(applicant, project)).toBe(true);
    await expect(submitAccessRequest(applicant, projectId, "")).rejects.toMatchObject({ status: 409 });
    await query("update users set status = 'disabled' where id = any($1::uuid[])", [[owner.id, parent.id, direct.id]]);
    expect(await withTransaction((client) => accessApprovers(projectId, client))).toEqual([superAdmin.id]);
  } finally {
    try {
      await query("delete from projects where id = $1", [projectId]);
      await query("delete from users where department_id = any($1::uuid[])", [[other, dept, root]]);
      for (const id of [other, dept, root]) await query("delete from departments where id = $1", [id]);
    } finally {
      await getPool().end();
    }
  }
});
