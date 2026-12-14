import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { accessApprovers, notifyAccess } from "@/lib/access-notifications";
import { projectReviewPath, urlUnderBase, withBasePath } from "@/lib/app-path";
import { getProjectById } from "@/lib/data";
import { query, withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { env, isDemoMode } from "@/lib/env";
import type { AccessAction, AccessDetail, AccessRequest } from "@/lib/project-access-types";
import { canManageProject, canViewProject, lockActiveProjectActor } from "@/lib/project-permission";
import { teamReviewEnabled } from "@/lib/project-review";
import type { UserProfile } from "@/lib/types";

export class AccessError extends Error {
  constructor(message = "原型或申请不存在，或无权操作", readonly status = 404) { super(message); }
}

type AccessRow = Omit<AccessRequest, "createdAt" | "decidedAt" | "revokedAt"> & {
  createdAt: Date; decidedAt: Date | null; revokedAt: Date | null;
};

const requestSelect = `select r.id, r.project_id as "projectId", p.name as "projectName",
  r.requester_id as "requesterId", u.name as "requesterName", d.name as "departmentName",
  r.reason, r.status, r.created_at as "createdAt", r.decided_by_name as "decidedByName",
  r.decided_at as "decidedAt", r.rejection_reason as "rejectionReason",
  r.revoked_by_name as "revokedByName", r.revoked_at as "revokedAt"
  from project_access_requests r join projects p on p.id = r.project_id and p.deleted_at is null
  join users u on u.id = r.requester_id join departments d on d.id = u.department_id`;

function mapRequest(row: AccessRow): AccessRequest {
  return { ...row, createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null, revokedAt: row.revokedAt?.toISOString() ?? null };
}

async function findRequest(id: string, client?: PoolClient) {
  if (isDemoMode) return demoStore.accessRequests.find((entry) => entry.id === id);
  const sql = requestSelect + " where r.id = $1";
  const { rows } = client ? await client.query<AccessRow>(sql, [id]) : await query<AccessRow>(sql, [id]);
  return rows[0] && mapRequest(rows[0]);
}

export async function listAccessRequests(actor: UserProfile, projectId: string) {
  const project = await getProjectById(projectId);
  if (!project || !await canManageProject(actor, project)) throw new AccessError();
  if (isDemoMode) return demoStore.accessRequests.filter((entry) =>
    entry.projectId === projectId && (entry.status === "pending" || entry.status === "approved"));
  const { rows } = await query<AccessRow>(
    requestSelect + " where r.project_id = $1 and r.status in ('pending','approved') order by r.created_at desc", [projectId],
  );
  return rows.map(mapRequest);
}

export async function readAccessRequest(actor: UserProfile, id: string): Promise<AccessDetail> {
  const request = await findRequest(id);
  const project = request && await getProjectById(request.projectId);
  if (!request || !project) throw new AccessError();
  const canManage = await canManageProject(actor, project);
  if (!canManage && actor.id !== request.requesterId) throw new AccessError();
  const openUrl = canManage || await canViewProject(actor, project)
    ? teamReviewEnabled() ? withBasePath(projectReviewPath(project.id)) : urlUnderBase(env.demoUrl, "/project/" + project.publicCode + "/")
    : undefined;
  return { ...request, canManage, openUrl };
}

// Use the same user → project lock order as project mutations. A revocation waits
// for existing project writes and cannot race an approval, a move or trashing.
async function changeAccess<T>(actor: UserProfile, projectId: string, work: (
  user: UserProfile, project: NonNullable<Awaited<ReturnType<typeof getProjectById>>>, client?: PoolClient,
) => Promise<T>) {
  if (isDemoMode) {
    const project = await getProjectById(projectId);
    const user = demoStore.users.find((u) => u.id === actor.id && u.status === "active" && !u.mustChangePassword);
    if (!project || !user) throw new AccessError();
    return work(user, project);
  }
  return withTransaction(async (client) => {
    const user = await lockActiveProjectActor(client, actor);
    if (!user) throw new AccessError();
    await client.query("select id from projects where id = $1 and deleted_at is null for update", [projectId]);
    const project = await getProjectById(projectId, client);
    if (!project) throw new AccessError();
    return work(user, project, client);
  });
}

export async function submitAccessRequest(actor: UserProfile, projectId: string, reason: string) {
  return changeAccess(actor, projectId, async (user, project, client) => {
    if (await canViewProject(user, project, client)) throw new AccessError("你已有此原型的使用权限", 409);
    const recipients = await accessApprovers(projectId, client);
    if (!recipients.length) throw new AccessError("暂无可用审批人，请联系系统管理员", 409);
    const duplicate = new AccessError("申请正在审批中，请勿重复提交", 409);
    let request: AccessRequest;
    if (client) {
      const { rows } = await client.query<{ id: string }>(
        `insert into project_access_requests (project_id, requester_id, reason) values ($1, $2, $3)
         on conflict do nothing returning id`, [projectId, user.id, reason],
      );
      if (!rows.length) throw duplicate;
      request = (await findRequest(rows[0].id, client))!;
    } else {
      if (demoStore.accessRequests.some((r) => r.projectId === projectId && r.requesterId === user.id &&
          (r.status === "pending" || r.status === "approved"))) throw duplicate;
      request = {
        id: randomUUID(), projectId, projectName: project.name, requesterId: user.id, requesterName: user.name,
        departmentName: user.departmentName, reason, status: "pending", createdAt: new Date().toISOString(),
        decidedByName: null, decidedAt: null, rejectionReason: null, revokedAt: null, revokedByName: null,
      };
      demoStore.accessRequests.unshift(request);
    }
    await notifyAccess(request, recipients, project.currentVersion, client);
    return request;
  });
}

export async function decideAccessRequest(actor: UserProfile, id: string, action: AccessAction, reason: string) {
  const previous = await findRequest(id);
  if (!previous) throw new AccessError();
  return changeAccess(actor, previous.projectId, async (user, project, client) => {
    if (user.id === previous.requesterId || !await canManageProject(user, project, client)) throw new AccessError();
    const revoke = action === "revoke";
    const expected = revoke ? "approved" : "pending";
    const processed = new AccessError("申请状态已更新，请查看最新处理结果", 409);
    const status = revoke ? "revoked" : action === "approve" ? "approved" : "rejected";
    const rejectionReason = action === "reject" && reason ? reason : null;
    let updated: AccessRequest;
    if (client) {
      const result = revoke
        ? await client.query(
          `update project_access_requests set status = 'revoked', revoked_by = $2, revoked_by_name = $3,
             revoked_at = clock_timestamp() where id = $1 and status = 'approved'`, [id, user.id, user.name])
        : await client.query(
          `update project_access_requests set status = $2, decided_by = $3, decided_by_name = $4,
             rejection_reason = $5, decided_at = clock_timestamp() where id = $1 and status = 'pending'`,
          [id, status, user.id, user.name, rejectionReason]);
      if (!result.rowCount) throw processed;
      updated = (await findRequest(id, client))!;
    } else {
      if (previous.status !== expected) throw processed;
      const now = new Date().toISOString();
      Object.assign(previous, revoke ? { status, revokedAt: now, revokedByName: user.name }
        : { status, decidedAt: now, decidedByName: user.name, rejectionReason });
      updated = previous;
    }
    await notifyAccess(updated, [updated.requesterId], project.currentVersion, client);
    return updated;
  });
}
