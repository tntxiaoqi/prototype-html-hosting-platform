import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { listDepartments } from "@/lib/data";
import { withTransaction } from "@/lib/db";
import { getAllowedDepartmentIds } from "@/lib/department-scope";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import {
  createTemporaryPassword,
  temporaryPasswordExpiry,
} from "@/lib/temp-password";
import type { UserProfile } from "@/lib/types";
import { DEFAULT_USER_STORAGE_QUOTA_BYTES } from "@/lib/storage-quota";
import { departmentIdSchema, departmentIdsSchema, resolveUserDepartments, saveUserDepartments } from "@/lib/user-department-settings";

const schema = z.object({
  account: z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{2,39}$/),
  name: z.string().trim().min(1).max(40),
  departmentId: departmentIdSchema,
  departmentIds: departmentIdsSchema.optional(),
  role: z.enum(["user", "admin", "super_admin"]),
  status: z.enum(["active", "disabled"]),
  storageQuotaBytes: z.number().int().min(5 * 1024 * 1024).max(1024 * 1024 * 1024 * 1024)
    .default(DEFAULT_USER_STORAGE_QUOTA_BYTES),
});

export async function POST(request: Request) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;

  const actor = await getCurrentUser();
  if (!actor || actor.role === "user") {
    return NextResponse.json({ message: "无权操作" }, { status: 403 });
  }

  const parsed = schema.safeParse(await readRequestJson(request));
  if (!parsed.success) {
    return NextResponse.json({ message: "人员信息无效，请检查必填项和账号格式" }, { status: 400 });
  }
  if (actor.role !== "super_admin" && parsed.data.role !== "user") {
    return NextResponse.json({ message: "普通管理员只能创建普通用户" }, { status: 403 });
  }

  const [allowedDepartments, departments] = await Promise.all([getAllowedDepartmentIds(actor), listDepartments()]);
  const membership = resolveUserDepartments(parsed.data, departments, allowedDepartments);
  if (membership.error) return NextResponse.json({ message: membership.error }, { status: membership.status });

  const account = parsed.data.account.toLowerCase();
  const tempPassword = createTemporaryPassword();
  const expiresAt = temporaryPasswordExpiry();
  const id = crypto.randomUUID();
  const user: UserProfile = {
    id,
    account,
    name: parsed.data.name,
    ...membership,
    role: parsed.data.role,
    status: parsed.data.status,
    mustChangePassword: true,
    tempPasswordExpiresAt: expiresAt,
    storageQuotaBytes: parsed.data.storageQuotaBytes,
    storageUsedBytes: 0,
    createdAt: new Date().toISOString(),
  };

  try {
    if (isDemoMode) {
      if (demoStore.users.some((item) => item.account.toLowerCase() === account)) {
        return NextResponse.json({ message: "账号已存在" }, { status: 409 });
      }
      demoStore.users.unshift(user);
      demoStore.passwords.set(account, tempPassword);
    } else {
      await withTransaction(async (client) => {
        await client.query(
          `insert into users (
             id, account, password_hash, name, department_id, role, status,
             must_change_password, temp_password_expires_at, storage_quota_bytes, created_at
           )
           values ($1, $2, $3, $4, $5, $6, $7, true, $8, $9, $10)`,
          [
            id,
            account,
            await hash(tempPassword, 10),
            parsed.data.name,
            membership.departmentId,
            parsed.data.role,
            parsed.data.status,
            expiresAt,
            parsed.data.storageQuotaBytes,
            user.createdAt,
          ],
        );
        await saveUserDepartments(client, id, membership.departmentIds);
        if (parsed.data.role === "admin") {
          await client.query(
            "insert into admin_department_scopes (admin_id, department_id) values ($1, $2)",
            [id, membership.departmentId],
          );
        }
      });
    }
    return NextResponse.json({ user, tempPassword, expiresAt }, { status: 201 });
  } catch (error) {
    const duplicate = typeof error === "object" && error && "code" in error && error.code === "23505";
    const missingDepartment = typeof error === "object" && error && "code" in error && error.code === "23503";
    return NextResponse.json(
      { message: duplicate ? "账号已存在" : missingDepartment ? "部门不存在" : "人员创建失败" },
      { status: duplicate ? 409 : 400 },
    );
  }
}
