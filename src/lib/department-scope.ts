import type { PoolClient } from "pg";
import { query } from "@/lib/db";
import { demoStore, getDepartmentDescendantIds } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { listDepartments } from "@/lib/data";
import type { Department, UserProfile } from "@/lib/types";
import { getMembershipDepartmentIds, type DepartmentMemberships } from "@/lib/department-memberships";

function descendants(departments: Department[], roots: string[]) {
  const result = new Set(roots);
  let changed = true;
  while (changed) {
    changed = false;
    for (const department of departments) {
      if (department.parentId && result.has(department.parentId) && !result.has(department.id)) {
        result.add(department.id);
        changed = true;
      }
    }
  }
  return result;
}

export async function getAllowedDepartmentIds(
  user: Pick<UserProfile, "id" | "role" | "departmentId">,
  client?: PoolClient,
) {
  if (user.role === "user") return new Set([user.departmentId]);
  if (isDemoMode) {
    if (user.role === "super_admin") {
      return new Set(demoStore.departments.map((item) => item.id));
    }
    return getDepartmentDescendantIds(user.departmentId);
  }

  const departments = await listDepartments(client);
  if (user.role === "super_admin") return new Set(departments.map((item) => item.id));

  const statement = "select department_id from admin_department_scopes where admin_id = $1";
  const parameters = [user.id];
  const scopeRows = await (client
    ? client.query<{ department_id: string }>(statement, parameters)
    : query<{ department_id: string }>(statement, parameters));
  const roots = scopeRows.rows.map((item) => item.department_id);
  if (roots.length === 0) roots.push(user.departmentId);
  return descendants(departments, roots);
}

export async function getProjectAccessDepartmentIds(
  user: Pick<UserProfile, "id" | "role"> & DepartmentMemberships,
  client?: PoolClient,
  managedDepartments?: ReadonlySet<string>,
) {
  const allowed = managedDepartments ?? await getAllowedDepartmentIds(user, client);
  if (user.role === "super_admin") return allowed;

  // Transactional callers recheck the saved memberships after locking the user.
  const departmentIds = client && !isDemoMode
    ? (await client.query<{ department_id: string }>(
      "select department_id from user_departments where user_id = $1", [user.id],
    )).rows.map(({ department_id }) => department_id)
    : user.departmentIds;
  return new Set([...allowed, ...getMembershipDepartmentIds({ ...user, departmentIds })]);
}
