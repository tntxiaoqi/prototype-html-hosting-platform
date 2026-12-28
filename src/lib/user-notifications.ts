import "server-only";

import type { PoolClient } from "pg";
import { query } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import type { AccessNotificationKind } from "@/lib/project-access-types";
import type { LockNotificationKind } from "@/lib/project-lock-types";

export interface UserNotification {
  kind?: "annotation_mention" | AccessNotificationKind | LockNotificationKind;
  id: string;
  projectId: string;
  version: number;
  projectName: string;
  title: string;
  summary: string;
  readAt: string | null;
  createdAt: string;
  viewerUrl: string;
}

export interface NotificationPage {
  notifications: UserNotification[];
  unreadCount: number;
  nextCursor: string | null;
}

interface NotificationRow {
  kind: string;
  id: string;
  project_id: string;
  version: number;
  project_name: string;
  title: string;
  summary: string;
  read_at: Date | null;
  created_at: Date;
  viewer_url: string;
}

function mapNotification(row: NotificationRow): UserNotification {
  return {
    ...(row.kind === "annotation_mention" || row.kind?.startsWith("access_") || row.kind?.startsWith("lock_")
      ? { kind: row.kind as UserNotification["kind"] } : {}),
    id: row.id,
    projectId: row.project_id,
    version: row.version,
    projectName: row.project_name,
    title: row.title,
    summary: row.summary,
    readAt: row.read_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    viewerUrl: row.viewer_url,
  };
}

export async function createProjectUpdateNotifications(client: PoolClient, projectId: string, version: number, projectName: string) {
  const title = "原型已更新";
  const summary = `「${projectName}」已发布 V${version}，点击查看该版本和变更报告。`;
  const viewerUrl = `/projects/${encodeURIComponent(projectId)}/versions?version=${version}`;
  await client.query(
    // Match version history permissions, including admins with explicit or inherited department scope.
    `with recursive direct_departments as (
       select department_id from projects where id = $1
       union
       select department_id from project_collaboration_departments where project_id = $1
     ), project_departments as (
       select d.id, d.parent_id
         from direct_departments p join departments d on d.id = p.department_id
       union
       select d.id, d.parent_id from departments d join project_departments child on d.id = child.parent_id
     ), eligible as (
       select f.user_id, f.project_id
       from project_follows f
       join users u on u.id = f.user_id and u.status = 'active' and not u.must_change_password
       join projects p on p.id = f.project_id
      where f.project_id = $1
        and (u.id = p.owner_id or u.role = 'super_admin'
          or exists (select 1 from project_access_requests r where r.project_id = p.id and r.requester_id = u.id and r.status = 'approved')
          or u.department_id in (select department_id from direct_departments)
          or exists (select 1 from user_departments ud join direct_departments d using (department_id) where ud.user_id = u.id)
          or (u.role = 'admin' and (
            exists (select 1 from admin_department_scopes s join project_departments d on d.id = s.department_id where s.admin_id = u.id)
            or (u.department_id in (select id from project_departments)
              and not exists (select 1 from admin_department_scopes s where s.admin_id = u.id))
          )))
      for key share of u skip locked
     )
     insert into user_notifications (user_id, project_id, version, project_name, title, summary, viewer_url)
     select user_id, project_id, $2, $3, $4, $5, $6 from eligible
     on conflict do nothing`,
    [projectId, version, projectName, title, summary, viewerUrl],
  );
}

export async function unreadNotificationCount(userId: string) {
  if (isDemoMode) return demoStore.notifications.filter((entry) =>
    entry.userId === userId && !entry.notification.readAt).length;
  const { rows } = await query<{ unread_count: string }>(
    "select count(*)::text as unread_count from user_notifications where user_id = $1 and read_at is null",
    [userId],
  );
  return Number(rows[0]?.unread_count ?? 0);
}

export async function listUserNotifications(userId: string, limit = 50, cursor: string | null = null): Promise<NotificationPage> {
  if (isDemoMode) {
    const items = demoStore.notifications.filter((entry) => entry.userId === userId).map((entry) => entry.notification);
    const offset = cursor ? items.findIndex((item) => item.id === cursor) + 1 : 0;
    const notifications = cursor && !offset ? [] : items.slice(offset, offset + limit);
    return {
      notifications, unreadCount: items.filter((item) => !item.readAt).length,
      nextCursor: items.length > offset + limit ? notifications.at(-1)?.id ?? null : null,
    };
  }
  const [items, unread] = await Promise.all([
    query<NotificationRow>(
      `select id, kind, project_id, version, project_name, title, summary, read_at, created_at, viewer_url
         from user_notifications
        where user_id = $1 and ($3::uuid is null or (created_at, id) < (
          select created_at, id from user_notifications where id = $3 and user_id = $1
        ))
        order by created_at desc, id desc limit $2`,
      [userId, limit + 1, cursor],
    ),
    unreadNotificationCount(userId),
  ]);
  const notifications = items.rows.slice(0, limit).map(mapNotification);
  return { notifications, unreadCount: unread, nextCursor: items.rows.length > limit ? notifications.at(-1)!.id : null };
}

export async function markNotificationRead(userId: string, id: string) {
  if (isDemoMode) {
    const entry = demoStore.notifications.find((item) => item.userId === userId && item.notification.id === id);
    if (!entry) return false;
    entry.notification.readAt ??= new Date().toISOString();
    return true;
  }
  const result = await query("update user_notifications set read_at = coalesce(read_at, clock_timestamp()) where id = $1 and user_id = $2", [id, userId]);
  return Boolean(result.rowCount);
}

export async function markAllNotificationsRead(userId: string) {
  if (isDemoMode) {
    const readAt = new Date().toISOString();
    for (const item of demoStore.notifications) {
      if (item.userId === userId) item.notification.readAt ??= readAt;
    }
    return;
  }
  await query("update user_notifications set read_at = clock_timestamp() where user_id = $1 and read_at is null", [userId]);
}
