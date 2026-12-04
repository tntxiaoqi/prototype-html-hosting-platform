import type { Department, UserProfile } from "@/lib/types";

export type DepartmentMemberships = Pick<UserProfile, "departmentId" | "departmentIds">;

export function getMembershipDepartmentIds(user: DepartmentMemberships) {
  return [...new Set([user.departmentId, ...(user.departmentIds ?? [])])];
}

export function canManageOrganizationUser(
  actorRole: UserProfile["role"],
  user: DepartmentMemberships & Pick<UserProfile, "role">,
  allowed: ReadonlySet<string>,
) {
  return actorRole === "super_admin" || (actorRole === "admin" && user.role === "user"
    && getMembershipDepartmentIds(user).every((id) => allowed.has(id)));
}

export function describeUserDepartments(
  user: DepartmentMemberships & Pick<UserProfile, "departmentName">,
  departments: Department[],
) {
  const byId = new Map(departments.map(({ id, name }) => [id, name]));
  const departmentIds = getMembershipDepartmentIds(user).filter((id) => id === user.departmentId || byId.has(id));
  return {
    departmentName: byId.get(user.departmentId) ?? user.departmentName,
    departmentIds,
    departmentNames: departmentIds.map((id) => byId.get(id) ?? user.departmentName),
  };
}

export const userDepartmentColumns = `
  array(select ud.department_id from user_departments ud where ud.user_id = u.id
        order by (ud.department_id = u.department_id) desc, ud.department_id) as department_ids,
  array(select md.name from user_departments ud join departments md on md.id = ud.department_id
        where ud.user_id = u.id
        order by (ud.department_id = u.department_id) desc, ud.department_id) as department_names`;

export function mapUserDepartments(row: Record<string, unknown>) {
  const departmentId = String(row.department_id);
  const departmentName = String(row.department_name ?? "未分配部门");
  const ids = (row.department_ids as string[] | undefined) ?? [];
  const names = (row.department_names as string[] | undefined) ?? [];
  const departmentIds = getMembershipDepartmentIds({ departmentId, departmentIds: ids });
  const byId = new Map(ids.map((id, index) => [id, names[index]]));
  return {
    departmentId,
    departmentName,
    departmentIds,
    departmentNames: departmentIds.map((id) => id === departmentId ? departmentName : byId.get(id) ?? "未分配部门"),
  };
}
