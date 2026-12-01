import type { PoolClient } from "pg";
import { z } from "zod";
import { listDepartments } from "@/lib/data";
import { getAllowedDepartmentIds } from "@/lib/department-scope";
import { isDemoMode } from "@/lib/env";
import type { PrototypeProject, UserProfile } from "@/lib/types";

export const collaborationDepartmentIdsSchema = z.array(
  isDemoMode ? z.string().min(1).max(100) : z.uuid().transform((id) => id.toLowerCase()),
).max(100);

export class InvalidCollaborationDepartments extends Error {}

export async function resolveCollaborationDepartments(
  actor: UserProfile,
  project: Pick<PrototypeProject, "ownerId" | "departmentId" | "collaborationDepartmentIds">,
  requested: string[],
  client?: PoolClient,
) {
  const selected = [...new Set(requested)].filter((id) => id !== project.departmentId);
  const previous = (project.collaborationDepartmentIds ?? []).filter((id) => id !== project.departmentId);
  const additions = selected.filter((id) => !previous.includes(id));
  if (additions.length) {
    const departmentIds = new Set((await listDepartments(client)).map((item) => item.id));
    if (additions.some((id) => !departmentIds.has(id))) {
      throw new InvalidCollaborationDepartments("所选协作部门不存在");
    }
  }
  if (actor.id === project.ownerId || actor.role === "super_admin") return selected;

  const allowed = await getAllowedDepartmentIds(actor, client);
  if (additions.some((id) => !allowed.has(id))) {
    throw new InvalidCollaborationDepartments("无权添加所选协作部门");
  }
  return [...selected.filter((id) => allowed.has(id)), ...previous.filter((id) => !allowed.has(id))];
}

export async function saveCollaborationDepartments(client: PoolClient, projectId: string, ids: string[]) {
  await client.query(
    "delete from project_collaboration_departments where project_id = $1 and not (department_id = any($2::uuid[]))",
    [projectId, ids],
  );
  if (ids.length) {
    await client.query(
      `insert into project_collaboration_departments (project_id, department_id)
       select $1, unnest($2::uuid[]) on conflict do nothing`,
      [projectId, ids],
    );
  }
}
