import type { PoolClient } from "pg";
import { canManageDepartment } from "@/lib/access-policy";
import { query } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { getAllowedDepartmentIds, getProjectAccessDepartmentIds } from "@/lib/department-scope";
import { isDemoMode } from "@/lib/env";
import type { PrototypeProject, UserProfile } from "@/lib/types";

export async function canManageProject(
  user: UserProfile,
  project: Pick<PrototypeProject, "ownerId" | "departmentId">,
  client?: PoolClient,
) {
  if (user.id === project.ownerId) return true;
  const allowed = await getAllowedDepartmentIds(user, client);
  return canManageDepartment(user, project.departmentId, allowed);
}

export async function canViewProject(
  user: Pick<UserProfile, "id" | "role" | "departmentId" | "departmentIds">,
  project: Pick<PrototypeProject, "id" | "ownerId" | "departmentId">,
  client?: PoolClient,
) {
  if (user.id === project.ownerId) return true;
  if (user.departmentId === project.departmentId) return true;
  const allowed = await getProjectAccessDepartmentIds(user, client);
  if (allowed.has(project.departmentId)) return true;
  if (isDemoMode) {
    const storedProject = demoStore.projects.find((item) => item.id === project.id);
    return storedProject?.collaborationDepartmentIds?.some((id) => allowed.has(id)) ?? false;
  }
  const statement = `select 1 from project_collaboration_departments
                     where project_id = $1 and department_id = any($2::uuid[]) limit 1`;
  const params = [project.id, [...allowed]];
  const result = await (client ? client.query(statement, params) : query(statement, params));
  return Boolean(result.rowCount);
}

export async function canDownloadProject(user: UserProfile, project: PrototypeProject) {
  return canManageProject(user, project);
}
