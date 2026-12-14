import "server-only";

import { query, withTransaction } from "@/lib/db";
import { getProjectAccessDepartmentIds } from "@/lib/department-scope";
import { canViewProject } from "@/lib/project-permission";
import type { UserProfile } from "@/lib/types";

interface ProjectFollowRow {
  project_id: string;
  department_id: string;
  owner_id: string;
  collaboration_department_ids: string[];
  granted: boolean;
}

export async function listFollowedProjects(user: UserProfile) {
  const result = await query<ProjectFollowRow>(
    `select f.project_id, p.department_id, p.owner_id,
            exists (select 1 from project_access_requests r where r.project_id = p.id and r.requester_id = f.user_id
                    and r.status = 'approved') as granted,
            array(select c.department_id from project_collaboration_departments c where c.project_id = p.id)
              as collaboration_department_ids
       from project_follows f join projects p on p.id = f.project_id
      where f.user_id = $1 and p.deleted_at is null order by f.project_id`,
    [user.id],
  );
  if (!result.rows.length) return [];
  const departments = await getProjectAccessDepartmentIds(user);
  return result.rows
    .filter((row) => row.granted || row.owner_id === user.id || departments.has(row.department_id) ||
      row.collaboration_department_ids.some((id) => departments.has(id)))
    .map((row) => row.project_id);
}

export async function projectFollowStatus(userId: string, projectId: string, following?: boolean) {
  return withTransaction(async (client) => {
    const users = await client.query<{ role: UserProfile["role"]; department_id: string }>(
      "select role, department_id from users where id = $1 and status = 'active' and not must_change_password for share",
      [userId],
    );
    const user = users.rows[0];
    if (!user) return null;

    const projects = await client.query<Pick<ProjectFollowRow, "owner_id" | "department_id">>(
      "select owner_id, department_id from projects where id = $1 and deleted_at is null for share",
      [projectId],
    );
    const project = projects.rows[0];
    if (!project || !(await canViewProject(
      { id: userId, role: user.role, departmentId: user.department_id },
      { id: projectId, ownerId: project.owner_id, departmentId: project.department_id },
      client,
    ))) return null;

    if (following === true) {
      await client.query(
        "insert into project_follows (project_id, user_id) values ($1, $2) on conflict do nothing",
        [projectId, userId],
      );
      return true;
    }
    if (following === false) {
      await client.query("delete from project_follows where project_id = $1 and user_id = $2", [projectId, userId]);
      return false;
    }
    const result = await client.query("select 1 from project_follows where project_id = $1 and user_id = $2", [projectId, userId]);
    return Boolean(result.rows[0]);
  });
}
