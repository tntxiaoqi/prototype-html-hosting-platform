import "server-only";

import type { PoolClient } from "pg";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { query, withTransaction } from "@/lib/db";
import { getProjectById } from "@/lib/data";
import { canManageProject } from "@/lib/project-permission";
import type { PrototypeProject, UserProfile } from "@/lib/types";
import type {
  LockConfirmation,
  ProjectLockRequest,
  ProjectLockState,
  ProjectResponsible,
} from "@/lib/project-lock-types";
import { responsibleFromUser } from "@/lib/project-lock-types";

export class ProjectLockError extends Error {
  constructor(message: string, readonly status = 400, readonly code?: string) {
    super(message);
  }
}

function iso(value: unknown) {
  return value ? new Date(String(value)).toISOString() : null;
}

function mapResponsible(row: Record<string, unknown>): ProjectResponsible {
  return {
    id: String(row.id ?? row.user_id),
    name: String(row.name),
    account: String(row.account),
    departmentId: String(row.department_id),
    departmentName: String(row.department_name ?? "未知部门"),
  };
}

function mapConfirmation(row: Record<string, unknown>): LockConfirmation {
  return {
    userId: String(row.user_id),
    userName: String(row.user_name ?? "未知人员"),
    status: row.confirmation_status as LockConfirmation["status"],
    confirmedAt: iso(row.confirmed_at),
  };
}

function mapRequest(row: Record<string, unknown>, confirmations: LockConfirmation[] = []): ProjectLockRequest {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    targetVersion: Number(row.target_version),
    requestedBy: String(row.requested_by),
    requestedByName: String(row.requested_by_name ?? "未知人员"),
    requestedAt: new Date(String(row.requested_at)).toISOString(),
    status: row.status as ProjectLockRequest["status"],
    completedAt: iso(row.completed_at),
    cancelledAt: iso(row.cancelled_at),
    confirmations,
  };
}

async function assertManage(actor: UserProfile, projectId: string, client?: PoolClient) {
  const project = await getProjectById(projectId, client);
  if (!project) throw new ProjectLockError("原型不存在或无权操作", 404, "PROJECT_NOT_FOUND");
  if (!(await canManageProject(actor, project, client))) throw new ProjectLockError("无权管理此原型", 403, "FORBIDDEN");
  return project;
}

async function listResponsibleUsers(projectId: string, client?: PoolClient) {
  if (isDemoMode) {
    const ids = (demoStore as DemoStoreCompat).responsibles.get(projectId) ?? [];
    return demoStore.users.filter((user) => ids.includes(user.id) && user.status === "active" && !user.mustChangePassword)
      .map(responsibleFromUser);
  }
  const statement = `select u.id, u.name, u.account, u.department_id, d.name as department_name
       from project_responsibles r join users u on u.id = r.user_id
       join departments d on d.id = u.department_id
      where r.project_id = $1 and u.status = 'active' and not u.must_change_password
      order by u.name, u.id`;
  const result = client
    ? await client.query(statement, [projectId])
    : await query(statement, [projectId]);
  return result.rows.map((row) => mapResponsible(row as unknown as Record<string, unknown>));
}

type DemoRequest = ProjectLockRequest & { confirmations: LockConfirmation[] };
type DemoStoreCompat = typeof demoStore & {
  responsibles: Map<string, string[]>;
  lockRequests: Map<string, DemoRequest>;
};

function ensureDemoState() {
  const store = demoStore as DemoStoreCompat;
  store.responsibles ??= new Map();
  store.lockRequests ??= new Map();
  return store;
}

export async function listProjectResponsibleCandidates() {
  if (isDemoMode) {
    return demoStore.users
      .filter((user) => user.status === "active" && !user.mustChangePassword)
      .map(responsibleFromUser)
      .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  }
  const result = await query(
    `select u.id, u.name, u.account, u.department_id, d.name as department_name
       from users u join departments d on d.id = u.department_id
      where u.status = 'active' and not u.must_change_password
      order by u.name, u.account`,
  );
  return result.rows.map((row) => mapResponsible(row));
}

async function listRequest(client: PoolClient | undefined, requestId: string) {
  if (isDemoMode) return ensureDemoState().lockRequests.get(requestId) ?? null;
  const requestResult = await client!.query(
    `select r.id, r.project_id, r.target_version, r.requested_by, u.name as requested_by_name,
            r.requested_at, r.status, r.completed_at, r.cancelled_at
       from project_lock_requests r join users u on u.id = r.requested_by where r.id = $1`, [requestId],
  );
  if (!requestResult.rows[0]) return null;
  const confirmations = await client!.query(
    `select c.user_id, u.name as user_name, c.status as confirmation_status, c.confirmed_at
       from project_lock_request_confirmations c join users u on u.id = c.user_id
      where c.request_id = $1 order by u.name, u.id`, [requestId],
  );
  return mapRequest(requestResult.rows[0], confirmations.rows.map((row) => mapConfirmation(row)));
}

async function notifyLockRequest(client: PoolClient, request: ProjectLockRequest, users: ProjectResponsible[], kind: "lock_request" | "lock_succeeded" | "lock_rejected", summary: string) {
  const viewerUrl = `/projects/${encodeURIComponent(request.projectId)}/versions?lockRequest=${encodeURIComponent(request.id)}`;
  const title = kind === "lock_request" ? "原型请求锁定版本" : kind === "lock_succeeded" ? "原型锁定版本已生效" : "原型锁定请求已拒绝";
  if (!users.length) return;
  const ids = users.map((user) => user.id);
  await client.query(
    `with inserted as (
       insert into user_notifications
         (user_id, project_id, version, kind, lock_request_id, project_name, title, summary, viewer_url)
       select u.id, $1, $2, $3, $4, p.name, $5, $6, $7
         from users u join projects p on p.id = $1
        where u.id = any($8::uuid[]) and u.status = 'active'
       on conflict do nothing returning id, user_id
     )
     insert into inbox_dingtalk_jobs (notification_id, binding_at)
     select i.id, b.bound_at from inserted i join user_dingtalk_bindings b on b.user_id = i.user_id`,
    [request.projectId, request.targetVersion, kind, request.id, title, summary, viewerUrl, ids],
  );
}

function notifyDemoLockRequest(request: ProjectLockRequest, users: ProjectResponsible[], kind: "lock_request" | "lock_succeeded" | "lock_rejected", summary: string) {
  const title = kind === "lock_request" ? "原型请求锁定版本" : kind === "lock_succeeded" ? "原型锁定版本已生效" : "原型锁定请求已拒绝";
  const viewerUrl = `/projects/${encodeURIComponent(request.projectId)}/versions?lockRequest=${encodeURIComponent(request.id)}`;
  const createdAt = new Date().toISOString();
  for (const user of users) {
    demoStore.notifications.unshift({
      userId: user.id,
      notification: {
        id: crypto.randomUUID(),
        kind,
        projectId: request.projectId,
        version: request.targetVersion,
        projectName: request.projectName ?? request.projectId,
        title,
        summary,
        readAt: null,
        createdAt,
        viewerUrl,
      },
    });
  }
}

export async function getProjectLockState(projectId: string, actorId?: string): Promise<ProjectLockState> {
  const project = await getProjectById(projectId);
  if (!project) throw new ProjectLockError("原型不存在或无权查看", 404, "PROJECT_NOT_FOUND");
  if (isDemoMode) {
    const store = ensureDemoState();
    const responsibles = await listResponsibleUsers(projectId);
    const pending = [...store.lockRequests.values()].find((item) => item.projectId === projectId && item.status === "pending") ?? null;
    return {
      projectId,
      currentVersion: project.currentVersion,
      lockedVersion: project.lockedVersion ?? null,
      effectiveVersion: responsibles.length ? (project.lockedVersion ?? project.currentVersion) : project.currentVersion,
      responsibles,
      pendingRequest: pending,
      myConfirmation: pending?.confirmations.find((item) => item.userId === actorId)?.status ?? null,
    };
  }
  const responsibles = await listResponsibleUsers(projectId);
  const requestResult = await query(
    `select r.id, r.project_id, r.target_version, r.requested_by, u.name as requested_by_name,
            r.requested_at, r.status, r.completed_at, r.cancelled_at
       from project_lock_requests r join users u on u.id = r.requested_by
      where r.project_id = $1 and r.status = 'pending'`, [projectId],
  );
  let pendingRequest: ProjectLockRequest | null = null;
  if (requestResult.rows[0]) {
    const confirmations = await query(
      `select c.user_id, u.name as user_name, c.status as confirmation_status, c.confirmed_at
         from project_lock_request_confirmations c join users u on u.id = c.user_id
        where c.request_id = $1 order by u.name, u.id`, [requestResult.rows[0].id],
    );
    pendingRequest = mapRequest(requestResult.rows[0], confirmations.rows.map((row) => mapConfirmation(row)));
  }
  return {
    projectId,
    currentVersion: project.currentVersion,
    lockedVersion: project.lockedVersion ?? null,
    effectiveVersion: responsibles.length ? (project.lockedVersion ?? project.currentVersion) : project.currentVersion,
    responsibles,
    pendingRequest,
    myConfirmation: pendingRequest?.confirmations.find((item) => item.userId === actorId)?.status ?? null,
  };
}

export async function setProjectResponsibles(actor: UserProfile, projectId: string, ids: string[]) {
  const uniqueIds = [...new Set(ids)];
  if (isDemoMode) {
    const project = await assertManage(actor, projectId);
    const store = ensureDemoState();
    const pending = [...store.lockRequests.values()].some((item) => item.projectId === projectId && item.status === "pending");
    if (pending) throw new ProjectLockError("当前有待确认的锁定请求，请先处理或取消", 409, "LOCK_REQUEST_PENDING");
    const selected = demoStore.users.filter((user) => uniqueIds.includes(user.id) && user.status === "active" && !user.mustChangePassword);
    if (selected.length !== uniqueIds.length) throw new ProjectLockError("负责人列表包含无效员工", 400, "INVALID_RESPONSIBLES");
    const previous = store.responsibles.get(projectId) ?? [];
    store.responsibles.set(projectId, uniqueIds);
    if (!previous.length && uniqueIds.length) project.lockedVersion = project.currentVersion;
    if (!uniqueIds.length) project.lockedVersion = null;
    return getProjectLockState(projectId, actor.id);
  }
  return withTransaction(async (client) => {
    await assertManage(actor, projectId, client);
    const pending = await client.query("select 1 from project_lock_requests where project_id = $1 and status = 'pending'", [projectId]);
    if (pending.rowCount) throw new ProjectLockError("当前有待确认的锁定请求，请先处理或取消", 409, "LOCK_REQUEST_PENDING");
    const valid = await client.query<{ id: string }>(
      "select id from users where id = any($1::uuid[]) and status = 'active' and not must_change_password", [uniqueIds],
    );
    if (valid.rowCount !== uniqueIds.length) throw new ProjectLockError("负责人列表包含无效员工", 400, "INVALID_RESPONSIBLES");
    const current = await client.query<{ count: string }>("select count(*)::text as count from project_responsibles where project_id = $1", [projectId]);
    await client.query("delete from project_responsibles where project_id = $1", [projectId]);
    if (uniqueIds.length) await client.query(
      "insert into project_responsibles (project_id, user_id, assigned_by) select $1, unnest($2::uuid[]), $3", [projectId, uniqueIds, actor.id],
    );
    if (Number(current.rows[0]?.count ?? 0) === 0 && uniqueIds.length) {
      await client.query("update projects set locked_version = current_version, locked_at = clock_timestamp(), locked_by = $2 where id = $1", [projectId, actor.id]);
    } else if (!uniqueIds.length) {
      await client.query("update projects set locked_version = null, locked_at = null, locked_by = null where id = $1", [projectId]);
    }
    return getProjectLockState(projectId, actor.id);
  });
}

export async function createProjectLockRequest(actor: UserProfile, projectId: string, targetVersion: number) {
  if (!Number.isInteger(targetVersion) || targetVersion < 1) throw new ProjectLockError("目标版本无效", 400, "INVALID_VERSION");
  if (isDemoMode) {
    const project = await assertManage(actor, projectId);
    const store = ensureDemoState();
    const responsibles = await listResponsibleUsers(projectId);
    if (!responsibles.length) throw new ProjectLockError("请先配置负责人", 409, "NO_RESPONSIBLES");
    const current = demoStore.currentVersions.get(projectId)?.version ?? project.currentVersion;
    const valid = targetVersion === current || (demoStore.archivedVersions.get(projectId) ?? []).some((item) => item.version === targetVersion);
    if (!valid) throw new ProjectLockError("目标版本不存在", 404, "VERSION_NOT_FOUND");
    for (const item of store.lockRequests.values()) {
      if (item.projectId === projectId && item.status === "pending") {
        item.status = "cancelled";
        demoStore.notifications.forEach((entry) => {
          if (entry.notification.kind === "lock_request" && entry.notification.viewerUrl.includes(`lockRequest=${item.id}`)) {
            entry.notification.readAt = new Date().toISOString();
          }
        });
      }
    }
    const request: DemoRequest = {
      id: crypto.randomUUID(), projectId, projectName: project.name, targetVersion, requestedBy: actor.id, requestedByName: actor.name,
      requestedAt: new Date().toISOString(), status: "pending", completedAt: null, cancelledAt: null,
      confirmations: responsibles.map((user) => ({
        userId: user.id,
        userName: user.name,
        status: user.id === actor.id ? "confirmed" : "pending",
        confirmedAt: user.id === actor.id ? new Date().toISOString() : null,
      })),
    };
    store.lockRequests.set(request.id, request);
    const pendingResponsibles = responsibles.filter((user) =>
      request.confirmations.some((confirmation) => confirmation.userId === user.id && confirmation.status === "pending"));
    if (pendingResponsibles.length) {
      notifyDemoLockRequest(request, pendingResponsibles, "lock_request", `${actor.name} 请求将「${project.name}」锁定为 V${targetVersion}，请确认。`);
    } else {
      request.status = "completed";
      request.completedAt = new Date().toISOString();
      project.lockedVersion = targetVersion;
      notifyDemoLockRequest(request, responsibles, "lock_succeeded", `「${project.name}」已由所有负责人确认，V${targetVersion} 现已成为开发版本。`);
    }
    return request;
  }
  return withTransaction(async (client) => {
    const project = await assertManage(actor, projectId, client);
    const responsibles = await listResponsibleUsers(projectId, client);
    if (!responsibles.length) throw new ProjectLockError("请先配置负责人", 409, "NO_RESPONSIBLES");
    const valid = await client.query("select 1 from projects where id = $1 and current_version = $2 union all select 1 from project_version_archives where project_id = $1 and version = $2", [projectId, targetVersion]);
    if (!valid.rowCount) throw new ProjectLockError("目标版本不存在", 404, "VERSION_NOT_FOUND");
    await client.query("update project_lock_requests set status = 'cancelled', cancelled_at = clock_timestamp(), cancelled_by = $2 where project_id = $1 and status = 'pending'", [projectId, actor.id]);
    await client.query(
      "update user_notifications set read_at = coalesce(read_at, clock_timestamp()) where project_id = $1 and kind = 'lock_request' and lock_request_id in (select id from project_lock_requests where project_id = $1 and status = 'cancelled')",
      [projectId],
    );
    const inserted = await client.query<{ id: string }>("insert into project_lock_requests (project_id, target_version, requested_by) values ($1, $2, $3) returning id", [projectId, targetVersion, actor.id]);
    const requestId = inserted.rows[0].id;
    await client.query("insert into project_lock_request_confirmations (request_id, project_id, user_id) select $1, $2, unnest($3::uuid[])", [requestId, projectId, responsibles.map((item) => item.id)]);
    await client.query(
      "update project_lock_request_confirmations set status = 'confirmed', confirmed_at = clock_timestamp() where request_id = $1 and user_id = $2",
      [requestId, actor.id],
    );
    const pending = await client.query("select 1 from project_lock_request_confirmations where request_id = $1 and status = 'pending'", [requestId]);
    if (!pending.rowCount) {
      await client.query("update project_lock_requests set status = 'completed', completed_at = clock_timestamp(), completed_by = $2 where id = $1", [requestId, actor.id]);
      await client.query("update projects set locked_version = $2, locked_at = clock_timestamp(), locked_by = $3 where id = $1", [projectId, targetVersion, actor.id]);
    }
    const request = await listRequest(client, requestId);
    if (!request) throw new ProjectLockError("锁定请求创建失败", 500);
    const pendingResponsibles = responsibles.filter((user) =>
      request.confirmations.some((confirmation) => confirmation.userId === user.id && confirmation.status === "pending"));
    if (request.status === "pending") {
      await notifyLockRequest(client, request, pendingResponsibles, "lock_request", `${actor.name} 请求将「${project.name}」锁定为 V${targetVersion}，请确认。`);
    } else {
      await notifyLockRequest(client, request, responsibles, "lock_succeeded", `「${project.name}」已由所有负责人确认，V${targetVersion} 现已成为开发版本。`);
    }
    return request;
  });
}

export async function cancelProjectLockRequest(actor: UserProfile, projectId: string, requestId: string) {
  if (isDemoMode) {
    await assertManage(actor, projectId);
    const request = ensureDemoState().lockRequests.get(requestId);
    if (!request || request.projectId !== projectId || request.status !== "pending") throw new ProjectLockError("待处理锁定请求不存在", 404, "LOCK_REQUEST_NOT_FOUND");
    request.status = "cancelled"; request.cancelledAt = new Date().toISOString();
    return request;
  }
  return withTransaction(async (client) => {
    await assertManage(actor, projectId, client);
    const updated = await client.query("update project_lock_requests set status = 'cancelled', cancelled_at = clock_timestamp(), cancelled_by = $3 where id = $1 and project_id = $2 and status = 'pending' returning id", [requestId, projectId, actor.id]);
    if (!updated.rowCount) throw new ProjectLockError("待处理锁定请求不存在", 404, "LOCK_REQUEST_NOT_FOUND");
    return listRequest(client, requestId);
  });
}

export async function confirmProjectLockRequest(actor: UserProfile, projectId: string, requestId: string, decision: "confirm" | "reject", reason?: string) {
  if (isDemoMode) {
    const request = ensureDemoState().lockRequests.get(requestId);
    if (!request || request.projectId !== projectId || request.status !== "pending") throw new ProjectLockError("待处理锁定请求不存在", 404, "LOCK_REQUEST_NOT_FOUND");
    const confirmation = request.confirmations.find((item) => item.userId === actor.id);
    if (!confirmation) throw new ProjectLockError("您不是此原型负责人", 403, "FORBIDDEN");
    confirmation.status = decision === "confirm" ? "confirmed" : "rejected";
    confirmation.confirmedAt = new Date().toISOString();
    demoStore.notifications.forEach((entry) => {
      if (entry.userId === actor.id && entry.notification.kind === "lock_request"
        && entry.notification.viewerUrl.includes(`lockRequest=${requestId}`)) {
        entry.notification.readAt = new Date().toISOString();
      }
    });
    if (decision === "reject") request.status = "rejected";
    else if (request.confirmations.every((item) => item.status === "confirmed")) {
      request.status = "completed"; request.completedAt = new Date().toISOString();
      const project = demoStore.projects.find((item) => item.id === projectId);
      if (project) project.lockedVersion = request.targetVersion;
    }
    const responsibles = await listResponsibleUsers(projectId);
    if (request.status === "completed") {
      notifyDemoLockRequest(request, responsibles, "lock_succeeded", `「${request.projectName ?? projectId}」已由所有负责人确认，V${request.targetVersion} 现已成为开发版本。`);
    } else if (request.status === "rejected") {
      notifyDemoLockRequest(request, responsibles, "lock_rejected", `${actor.name} 已拒绝「${request.projectName ?? projectId}」的 V${request.targetVersion} 锁定请求。`);
    }
    return request;
  }
  return withTransaction(async (client) => {
    const requestRow = await client.query("select r.*, p.name as project_name from project_lock_requests r join projects p on p.id = r.project_id where r.id = $1 and r.project_id = $2 and r.status = 'pending' for update", [requestId, projectId]);
    const row = requestRow.rows[0];
    if (!row) throw new ProjectLockError("待处理锁定请求不存在", 404, "LOCK_REQUEST_NOT_FOUND");
    const updated = await client.query("update project_lock_request_confirmations set status = $3, confirmed_at = clock_timestamp() where request_id = $1 and user_id = $2 and status = 'pending' returning user_id", [requestId, actor.id, decision === "confirm" ? "confirmed" : "rejected"]);
    if (!updated.rowCount) throw new ProjectLockError("您不是此原型负责人或已经处理过请求", 403, "FORBIDDEN");
    await client.query(
      "update user_notifications set read_at = coalesce(read_at, clock_timestamp()) where user_id = $2 and lock_request_id = $1 and kind = 'lock_request'",
      [requestId, actor.id],
    );
    if (decision === "reject") {
      await client.query("update project_lock_requests set status = 'rejected', rejected_at = clock_timestamp(), rejected_by = $2, rejection_reason = $3 where id = $1", [requestId, actor.id, reason?.slice(0, 200) ?? null]);
    } else {
      const pending = await client.query("select 1 from project_lock_request_confirmations where request_id = $1 and status = 'pending'", [requestId]);
      if (!pending.rowCount) {
        await client.query("update project_lock_requests set status = 'completed', completed_at = clock_timestamp(), completed_by = $2 where id = $1", [requestId, actor.id]);
        await client.query("update projects set locked_version = $2, locked_at = clock_timestamp(), locked_by = $3 where id = $1", [projectId, row.target_version, actor.id]);
      }
    }
    const request = await listRequest(client, requestId);
    if (!request) throw new ProjectLockError("锁定请求不存在", 404);
    const responsibles = await listResponsibleUsers(projectId, client);
    if (request.status === "completed") await notifyLockRequest(client, request, responsibles, "lock_succeeded", `「${row.project_name}」已由所有负责人确认，V${row.target_version} 现已成为开发版本。`);
    if (request.status === "rejected") await notifyLockRequest(client, request, responsibles, "lock_rejected", `${actor.name} 已拒绝「${row.project_name}」的 V${row.target_version} 锁定请求。`);
    return request;
  });
}

export async function listPendingLockRequests(userId: string) {
  if (isDemoMode) return [...ensureDemoState().lockRequests.values()].filter((item) => item.status === "pending" && item.confirmations.some((confirmation) => confirmation.userId === userId && confirmation.status === "pending"));
  const result = await query(
    `select r.id, r.project_id, p.name as project_name, r.target_version, r.requested_by, ru.name as requested_by_name,
            r.requested_at, r.status, r.completed_at, r.cancelled_at
       from project_lock_requests r join projects p on p.id = r.project_id
       join project_lock_request_confirmations c on c.request_id = r.id
       join users ru on ru.id = r.requested_by
      where c.user_id = $1 and c.status = 'pending' and r.status = 'pending'
      order by r.requested_at desc`, [userId],
  );
  return Promise.all(result.rows.map(async (row) => {
    const confirmations = await query("select c.user_id, u.name as user_name, c.status as confirmation_status, c.confirmed_at from project_lock_request_confirmations c join users u on u.id = c.user_id where c.request_id = $1 order by u.name, u.id", [row.id]);
    return { ...mapRequest(row, confirmations.rows.map((item) => mapConfirmation(item))), projectName: String(row.project_name) };
  }));
}

export async function getEffectiveVersion(project: Pick<PrototypeProject, "id" | "currentVersion" | "lockedVersion">) {
  if (isDemoMode) {
    const responsibles = (ensureDemoState().responsibles.get(project.id) ?? []);
    return responsibles.length ? (project.lockedVersion ?? project.currentVersion) : project.currentVersion;
  }
  const result = await query<{ locked_version: number | null; responsible_count: string }>(
    `select p.locked_version, count(r.user_id)::text as responsible_count from projects p
      left join project_responsibles r on r.project_id = p.id where p.id = $1 group by p.id`, [project.id],
  );
  const row = result.rows[0];
  return row && Number(row.responsible_count) > 0 ? (row.locked_version ?? project.currentVersion) : project.currentVersion;
}

export async function getLockActor() {
  return getCurrentUser();
}

export const projectIdSchema = z.string().min(1);
