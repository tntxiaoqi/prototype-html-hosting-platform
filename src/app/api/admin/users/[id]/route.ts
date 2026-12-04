import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { listDepartments, listUsers } from "@/lib/data";
import { query, withTransaction } from "@/lib/db";
import { getAllowedDepartmentIds } from "@/lib/department-scope";
import { canManageOrganizationUser } from "@/lib/department-memberships";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { rejectInvalidOrigin } from "@/lib/security";
import { readRequestJson } from "@/lib/request-json";
import { departmentIdSchema, departmentIdsSchema, getLockedOrganizationUser, resolveUserDepartments, saveUserDepartments } from "@/lib/user-department-settings";

const schema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  departmentId: departmentIdSchema.optional(),
  departmentIds: departmentIdsSchema.optional(),
  role: z.enum(["user", "admin", "super_admin"]).optional(),
  status: z.enum(["active", "disabled"]).optional(),
  storageQuotaBytes: z.number().int().min(5 * 1024 * 1024).max(1024 * 1024 * 1024 * 1024).optional(),
});

async function contextFor(request: Request, id: string) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return { error: originError };
  const actor = await getCurrentUser();
  if (!actor || actor.role === "user") {
    return { error: NextResponse.json({ message: "无权操作" }, { status: 403 }) };
  }
  const target = (await listUsers()).find((item) => item.id === id);
  const allowed = await getAllowedDepartmentIds(actor);
  if (!target || !canManageOrganizationUser(actor.role, target, allowed)) {
    return { error: NextResponse.json({ message: "人员不存在或超出管理范围" }, { status: 404 }) };
  }
  return { actor, target, allowed };
}

async function wouldRemoveLastSuperAdmin(id: string, nextRole?: string, deleting = false) {
  if (isDemoMode) {
    const target = demoStore.users.find((item) => item.id === id);
    return Boolean(
      target?.role === "super_admin" &&
      (deleting || nextRole && nextRole !== "super_admin") &&
      demoStore.users.filter((item) => item.role === "super_admin").length <= 1,
    );
  }
  const result = await query<{ role: string; count: string }>(
    `select (select role::text from users where id = $1) as role,
            (select count(*) from users where role = 'super_admin')::text as count`,
    [id],
  );
  const row = result.rows[0];
  return Boolean(row?.role === "super_admin" && (deleting || nextRole && nextRole !== "super_admin") && Number(row.count) <= 1);
}

export async function PATCH(request: Request, routeContext: { params: Promise<{ id: string }> }) {
  const { id } = await routeContext.params;
  const info = await contextFor(request, id);
  if (info.error) return info.error;
  const parsed = schema.safeParse(await readRequestJson(request));
  if (!parsed.success) return NextResponse.json({ message: "人员设置无效" }, { status: 400 });
  if (info.actor!.role !== "super_admin" && parsed.data.role !== undefined) {
    return NextResponse.json({ message: "普通管理员不能修改用户角色" }, { status: 403 });
  }
  if (id === info.actor!.id && parsed.data.status === "disabled") {
    return NextResponse.json({ message: "不能停用当前登录账号" }, { status: 400 });
  }
  if (await wouldRemoveLastSuperAdmin(id, parsed.data.role)) {
    return NextResponse.json({ message: "系统至少需要保留一名超级管理员" }, { status: 400 });
  }

  const editingDepartments = parsed.data.departmentId !== undefined || parsed.data.departmentIds !== undefined;
  if (isDemoMode) {
    const target = demoStore.users.find((item) => item.id === id);
    if (!target || !canManageOrganizationUser(info.actor!.role, target, info.allowed!)) {
      return NextResponse.json({ message: "人员不存在或超出管理范围" }, { status: 404 });
    }
    if (editingDepartments) {
      const membership = resolveUserDepartments(parsed.data, demoStore.departments, info.allowed!, target);
      if (membership.error) return NextResponse.json({ message: membership.error }, { status: membership.status });
      const moved = membership.departmentId !== target.departmentId;
      Object.assign(target, membership);
      if (moved) {
        demoStore.projects.forEach((project) => {
          if (project.ownerId === target.id) {
            project.departmentId = membership.departmentId;
            project.departmentName = membership.departmentName;
            project.collaborationDepartmentIds = project.collaborationDepartmentIds?.filter((id) => id !== membership.departmentId);
          }
        });
      }
    }
    if (parsed.data.name) target.name = parsed.data.name;
    if (parsed.data.role) target.role = parsed.data.role;
    if (parsed.data.status) target.status = parsed.data.status;
    if (parsed.data.storageQuotaBytes !== undefined) {
      target.storageQuotaBytes = parsed.data.storageQuotaBytes;
    }
    return NextResponse.json({ ok: true });
  }

  return withTransaction(async (client) => {
    const target = await getLockedOrganizationUser(client, id);
    if (!target || !canManageOrganizationUser(info.actor!.role, target, info.allowed!)) {
      return NextResponse.json({ message: "人员不存在或超出管理范围" }, { status: 404 });
    }
    const membership = editingDepartments
      ? resolveUserDepartments(parsed.data, await listDepartments(client), info.allowed!, target)
      : null;
    if (membership?.error) return NextResponse.json({ message: membership.error }, { status: membership.status });
    const targetDepartmentId = membership?.departmentId ?? target.departmentId;
    const moved = targetDepartmentId !== target.departmentId;
    const targetRole = parsed.data.role ?? target.role;
    const values: unknown[] = [];
    const assignments = ["updated_at = now()"];
    if (parsed.data.name) {
      values.push(parsed.data.name);
      assignments.push(`name = $${values.length}`);
    }
    if (moved) {
      values.push(targetDepartmentId);
      assignments.push(`department_id = $${values.length}`);
    }
    if (parsed.data.role) {
      values.push(parsed.data.role);
      assignments.push(`role = $${values.length}`);
    }
    if (parsed.data.status) {
      values.push(parsed.data.status);
      assignments.push(`status = $${values.length}`);
    }
    if (parsed.data.storageQuotaBytes !== undefined) {
      values.push(parsed.data.storageQuotaBytes);
      assignments.push(`storage_quota_bytes = $${values.length}`);
    }
    values.push(id);
    await client.query(`update users set ${assignments.join(", ")} where id = $${values.length}`, values);
    if (membership) await saveUserDepartments(client, id, membership.departmentIds);
    if (moved) {
      await client.query(
        "update projects set department_id = $1 where owner_id = $2",
        [targetDepartmentId, id],
      );
      await client.query(
        `delete from project_collaboration_departments c using projects p
          where c.project_id = p.id and c.department_id = p.department_id and p.owner_id = $1`,
        [id],
      );
    }
    if (targetRole !== target.role || (moved && targetRole === "admin")) {
      await client.query("delete from admin_department_scopes where admin_id = $1", [id]);
      if (targetRole === "admin") {
        await client.query(
          "insert into admin_department_scopes (admin_id, department_id) values ($1, $2)",
          [id, targetDepartmentId],
        );
      }
    }
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(request: Request, routeContext: { params: Promise<{ id: string }> }) {
  const { id } = await routeContext.params;
  const info = await contextFor(request, id);
  if (info.error) return info.error;
  if (id === info.actor!.id) {
    return NextResponse.json({ message: "不能删除当前登录账号" }, { status: 400 });
  }
  if (await wouldRemoveLastSuperAdmin(id, undefined, true)) {
    return NextResponse.json({ message: "系统至少需要保留一名超级管理员" }, { status: 400 });
  }
  if (isDemoMode) {
    if (demoStore.projects.some((item) => item.ownerId === id)) {
      return NextResponse.json({ message: "该账号名下仍有原型（含回收站），可改为停用账号。" }, { status: 409 });
    }
    const index = demoStore.users.findIndex((item) => item.id === id);
    if (index >= 0) demoStore.users.splice(index, 1);
    return NextResponse.json({ ok: true });
  }

  return withTransaction(async (client) => {
    const target = await getLockedOrganizationUser(client, id);
    if (!target || !canManageOrganizationUser(info.actor!.role, target, info.allowed!)) {
      return NextResponse.json({ message: "人员不存在或超出管理范围" }, { status: 404 });
    }
    const projects = await client.query("select 1 from projects where owner_id = $1 limit 1", [id]);
    if (projects.rowCount) {
      return NextResponse.json({ message: "该账号名下仍有原型（含回收站），可改为停用账号。" }, { status: 409 });
    }
    await client.query("delete from users where id = $1", [id]);
    return NextResponse.json({ ok: true });
  });
}
