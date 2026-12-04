import "server-only";

import { z } from "zod";
import { query, withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { getAllowedDepartmentIds } from "@/lib/department-scope";
import { isDemoMode } from "@/lib/env";
import { canManageProject } from "@/lib/project-permission";
import type { TrashedProject, UserProfile } from "@/lib/types";

export async function listTrashedProjects(actor: UserProfile): Promise<TrashedProject[]> {
  const managedDepartments = actor.role === "admin" ? [...await getAllowedDepartmentIds(actor)] : [];
  if (isDemoMode) {
    return demoStore.projects.flatMap((project) => {
      const { id, name, ownerName, departmentName, deletedAt, deletedByName } = project;
      if (!deletedAt || (project.ownerId !== actor.id && actor.role !== "super_admin"
        && !managedDepartments.includes(project.departmentId))) return [];
      return [{ id, name, ownerName, departmentName, deletedAt, deletedByName: deletedByName ?? null }];
    }).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt) || a.id.localeCompare(b.id));
  }
  const { rows } = await query<Omit<TrashedProject, "deletedAt"> & { deletedAt: Date }>(
    `select p.id, p.name, u.name as "ownerName", d.name as "departmentName",
            p.deleted_at as "deletedAt", p.deleted_by_name as "deletedByName"
       from projects p join users u on u.id = p.owner_id join departments d on d.id = p.department_id
      where p.deleted_at is not null and ($3::boolean or p.owner_id = $1 or p.department_id = any($2::uuid[]))
      order by p.deleted_at desc, p.id`,
    [actor.id, managedDepartments, actor.role === "super_admin"],
  );
  return rows.map((row) => ({ ...row, deletedAt: row.deletedAt.toISOString() }));
}

export async function setProjectTrashed(actor: UserProfile, id: string, trashed: boolean) {
  if (isDemoMode) {
    const user = demoStore.users.find((item) => item.id === actor.id && item.status === "active" && !item.mustChangePassword);
    const project = demoStore.projects.find((item) => item.id === id);
    if (!user || !project || !(await canManageProject(user, project))) return false;
    if (Boolean(project.deletedAt) === trashed) return true;
    project.deletedAt = trashed ? new Date().toISOString() : null;
    project.deletedByName = trashed ? user.name : null;
    if (trashed) project.shareVersion += 1;
    return true;
  }
  if (!z.uuid().safeParse(id).success) return false;
  return withTransaction(async (client) => {
    const { rows: [profile] } = await client.query<Pick<UserProfile, "name" | "role" | "departmentId">>(
      `select name, role, department_id as "departmentId"
         from users where id = $1 and status = 'active' and not must_change_password for share`, [actor.id],
    );
    if (!profile) return false;
    const { rows: [project] } = await client.query<{ ownerId: string; departmentId: string; deletedAt: Date | null }>(
      `select owner_id as "ownerId", department_id as "departmentId", deleted_at as "deletedAt"
         from projects where id = $1 for update`, [id],
    );
    if (!project || !(await canManageProject({ ...actor, ...profile }, project, client))) return false;
    if (Boolean(project.deletedAt) === trashed) return true;
    if (trashed) {
      await client.query(
        "update projects set deleted_at = now(), deleted_by = $2, deleted_by_name = $3, share_version = share_version + 1 where id = $1",
        [id, actor.id, profile.name],
      );
      await client.query(
        `update project_version_analyses set status = 'queued', available_at = now(),
           attempts = greatest(attempts - 1, 0), claim_token = null, lease_until = null
         where project_id = $1 and status = 'running'`, [id],
      );
    } else {
      await client.query("update projects set deleted_at = null, deleted_by = null, deleted_by_name = null where id = $1", [id]);
    }
    return true;
  });
}
