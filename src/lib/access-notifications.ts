import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { demoStore, getDepartmentDescendantIds } from "@/lib/demo-store";
import type { AccessRequest, AccessNotificationKind } from "@/lib/project-access-types";

export async function accessApprovers(projectId: string, client?: PoolClient) {
  if (!client) {
    const project = demoStore.projects.find((item) => item.id === projectId && !item.deletedAt);
    if (!project) return [];
    const active = demoStore.users.filter((u) => u.status === "active" && !u.mustChangePassword);
    const managers = active.filter((u) => u.id === project.ownerId ||
      (u.role === "admin" && getDepartmentDescendantIds(u.departmentId).has(project.departmentId)));
    return (managers.length ? managers : active.filter((u) => u.role === "super_admin")).map((u) => u.id);
  }

  // Match getAllowedDepartmentIds: explicit roots replace the administrator's own department.
  const { rows } = await client.query<{ id: string }>(
    `with recursive project as (
       select owner_id, department_id from projects where id = $1 and deleted_at is null
     ), ancestors as (
       select d.id, d.parent_id from departments d join project p on p.department_id = d.id
       union select d.id, d.parent_id from departments d join ancestors a on d.id = a.parent_id
     ), eligible as (
       select id, role, department_id from users where status = 'active' and not must_change_password
     ), managers as (
       select u.id from eligible u, project p where u.id = p.owner_id or (u.role = 'admin' and (
         exists (select 1 from admin_department_scopes s join ancestors a on a.id = s.department_id where s.admin_id = u.id)
         or (u.department_id in (select id from ancestors)
             and not exists (select 1 from admin_department_scopes s where s.admin_id = u.id))
       ))
     )
     select id from managers
     union all select id from eligible where role = 'super_admin' and not exists (select 1 from managers)
       and exists (select 1 from project)`, [projectId],
  );
  return rows.map(({ id }) => id);
}

const events: Record<AccessRequest["status"], [AccessNotificationKind, string]> = {
  pending: ["access_request", "原型查看申请"],
  approved: ["access_approved", "原型查看申请已通过"],
  rejected: ["access_rejected", "原型查看申请已拒绝"],
  revoked: ["access_revoked", "原型个人授权已撤销"],
};

export async function notifyAccess(
  request: AccessRequest, recipients: string[], version: number, client?: PoolClient,
) {
  const { projectId, projectName, status, requesterName, departmentName, reason, decidedByName, revokedByName } = request;
  const [kind, title] = events[status];
  const summary = {
    pending: `${requesterName}（${departmentName}）申请查看「${projectName}」${reason ? "，理由为 " + reason : "。"}`,
    approved: `${decidedByName} 已同意你查看「${projectName}」，现在可以参与协作。`,
    rejected: `${decidedByName} 已拒绝你查看「${projectName}」的申请。${request.rejectionReason ?? ""}`,
    revoked: `${revokedByName} 已撤销你对「${projectName}」的个人授权。`,
  }[status];
  const viewerUrl = "/notifications/access/" + request.id;
  if (!client) {
    for (const userId of recipients) {
      demoStore.notifications.unshift({ userId, notification: {
        id: randomUUID(), kind, projectId, version, projectName, title, summary, viewerUrl,
        readAt: null, createdAt: new Date().toISOString(),
      } });
    }
    return;
  }
  await client.query(
    `with inbox as (
       insert into user_notifications (user_id, project_id, version, kind, access_request_id, project_name, title, summary, viewer_url)
       select u.id, $1, $2, $3, $4, $5, $6, $7, $8 from users u where u.id = any($9::uuid[]) and u.status = 'active'
       on conflict do nothing returning id, user_id
     )
     insert into inbox_dingtalk_jobs (notification_id, binding_at)
     select i.id, b.bound_at from inbox i join user_dingtalk_bindings b on b.user_id = i.user_id`,
    [projectId, version, kind, request.id, projectName, title, summary, viewerUrl, recipients],
  );
}
