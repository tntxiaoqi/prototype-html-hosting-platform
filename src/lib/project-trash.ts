import "server-only";

import { z } from "zod";
import { query, withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { getAllowedDepartmentIds } from "@/lib/department-scope";
import { isDemoMode } from "@/lib/env";
import { hasDemoCollaboratorDocuments } from "@/lib/project-documents-demo";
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

type TrashAction = "check" | "trash" | "restore";
type TrashResult = "ok" | "unavailable" | "blocked";

export async function runProjectTrashAction(actor: UserProfile, id: string, action: TrashAction): Promise<TrashResult> {
  const trashed = action === "trash";
  if (isDemoMode) {
    const user = demoStore.users.find((item) => item.id === actor.id && item.status === "active" && !item.mustChangePassword);
    const project = demoStore.projects.find((item) => item.id === id);
    if (!user || !project || !(await canManageProject(user, project))) return "unavailable";
    if (action === "check" && project.deletedAt) return "unavailable";
    if (action !== "check" && Boolean(project.deletedAt) === trashed) return "ok";
    if (action !== "restore" && hasDemoCollaboratorDocuments(id, project.ownerId)) return "blocked";
    if (action === "check") return "ok";
    project.deletedAt = trashed ? new Date().toISOString() : null;
    project.deletedByName = trashed ? user.name : null;
    if (trashed) project.shareVersion += 1;
    return "ok";
  }
  if (!z.uuid().safeParse(id).success) return "unavailable";
  return withTransaction<TrashResult>(async (client) => {
    const { rows: [profile] } = await client.query<Pick<UserProfile, "name" | "role" | "departmentId">>(
      `select name, role, department_id as "departmentId"
         from users where id = $1 and status = 'active' and not must_change_password for share`, [actor.id],
    );
    if (!profile) return "unavailable";
    const { rows: [project] } = await client.query<{ ownerId: string; departmentId: string; deletedAt: Date | null }>(
      `select owner_id as "ownerId", department_id as "departmentId", deleted_at as "deletedAt"
         from projects where id = $1 ${action === "check" ? "for share" : "for update"}`, [id],
    );
    if (!project || !(await canManageProject({ ...actor, ...profile }, project, client))) return "unavailable";
    if (action === "check" && project.deletedAt) return "unavailable";
    if (action !== "check" && Boolean(project.deletedAt) === trashed) return "ok";
    if (action !== "restore") {
      // Document writes lock the same project. Check after acquiring it so a concurrent upload is visible.
      const { rowCount } = await client.query(
        `select 1 from project_documents d
          where d.project_id = $1 and d.deleted_at is null and d.current_version is not null
            and (d.created_by is distinct from $2 or exists (
              select 1 from project_document_versions v
               where v.document_id = d.id and v.edited_by is distinct from $2
            )) limit 1`,
        [id, project.ownerId],
      );
      if (rowCount) return "blocked";
      if (action === "check") return "ok";
    }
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
    return "ok";
  });
}
