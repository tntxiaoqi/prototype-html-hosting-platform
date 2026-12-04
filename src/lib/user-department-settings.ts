import type { PoolClient } from "pg";
import { z } from "zod";
import { getMembershipDepartmentIds, type DepartmentMemberships } from "@/lib/department-memberships";
import { isDemoMode } from "@/lib/env";
import type { Department, UserProfile } from "@/lib/types";

export const departmentIdSchema = isDemoMode
  ? z.string().trim().min(1).max(100)
  : z.uuid().transform((id) => id.toLowerCase());
export const departmentIdsSchema = z.array(departmentIdSchema).max(100);

export async function getLockedOrganizationUser(client: PoolClient, userId: string) {
  const { rows: [user] } = await client.query<Pick<UserProfile, "departmentId" | "role">>(
    'select department_id as "departmentId", role from users where id = $1 for update', [userId],
  );
  if (!user) return null;
  const { rows } = await client.query<{ department_id: string }>(
    "select department_id from user_departments where user_id = $1", [userId],
  );
  return { ...user, departmentIds: rows.map(({ department_id }) => department_id) };
}

export function resolveUserDepartments(
  input: Partial<DepartmentMemberships>,
  departments: readonly Department[],
  allowed: ReadonlySet<string>,
  existing?: DepartmentMemberships,
) {
  const current = existing ? getMembershipDepartmentIds(existing) : [];
  const departmentId = input.departmentId ?? existing?.departmentId;
  const department = departments.find(({ id }) => id === departmentId);
  if (!department) return { error: "部门不存在", status: 400 } as const;
  const requested = input.departmentIds ?? current.filter((id) => id !== existing?.departmentId);
  const departmentIds = getMembershipDepartmentIds({ departmentId: department.id, departmentIds: requested });
  const byId = new Map(departments.map(({ id, name }) => [id, name]));
  if (departmentIds.some((id) => !byId.has(id))) return { error: "部门不存在", status: 400 } as const;

  const changedIds = [
    ...departmentIds.filter((id) => !current.includes(id)),
    ...current.filter((id) => !departmentIds.includes(id)),
  ];
  if (!allowed.has(department.id) || changedIds.some((id) => !allowed.has(id))) {
    return { error: "目标部门超出管理范围", status: 403 } as const;
  }
  return {
    departmentId: department.id,
    departmentName: department.name,
    departmentIds,
    departmentNames: departmentIds.map((id) => byId.get(id)!),
  };
}

export async function saveUserDepartments(client: PoolClient, userId: string, departmentIds: string[]) {
  await client.query(
    "delete from user_departments where user_id = $1 and not (department_id = any($2::uuid[]))",
    [userId, departmentIds],
  );
  await client.query(
    `insert into user_departments (user_id, department_id)
      select $1, unnest($2::uuid[]) on conflict do nothing`,
    [userId, departmentIds],
  );
}
