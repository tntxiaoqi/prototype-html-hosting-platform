import type { PoolClient } from "pg";
import { canManageDepartment } from "@/lib/access-policy";
import { query } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { getAllowedDepartmentIds, getProjectAccessDepartmentIds } from "@/lib/department-scope";
import { isDemoMode } from "@/lib/env";
import type { PrototypeProject, UserProfile } from "@/lib/types";

export async function lockActiveProjectActor(client: PoolClient, actor: UserProfile) {
  const { rows: [user] } = await client.query<Pick<UserProfile, "role" | "departmentId">>(
    `select role, department_id as "departmentId" from users
      where id = $1 and status = 'active' and not must_change_password for share`,
    [actor.id],
  );
  return user ? { ...actor, ...user } : null;
}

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
    return Boolean(storedProject?.collaborationDepartmentIds?.some((id) => allowed.has(id))) ||
      demoStore.accessRequests.some((r) => r.projectId === project.id && r.requesterId === user.id && r.status === "approved");
  }
  const statement = `select 1 from project_collaboration_departments
                     where project_id = $1 and department_id = any($2::uuid[])
                     union all select 1 from project_access_requests
                     where project_id = $1 and requester_id = $3 and status = 'approved' limit 1`;
  const params = [project.id, [...allowed], user.id];
  const result = await (client ? client.query(statement, params) : query(statement, params));
  return Boolean(result.rowCount);
}

export async function canDownloadProject(user: UserProfile, project: PrototypeProject) {
  return canViewProject(user, project);
}
