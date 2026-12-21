import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { query, withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { collaborationDepartmentIdsSchema, InvalidCollaborationDepartments, resolveCollaborationDepartments, saveCollaborationDepartments } from "@/lib/project-collaboration";
import { canManageProject, canViewProject, lockActiveProjectActor } from "@/lib/project-permission";
import { maxProjectTags, mergeProjectTagEdits, projectTagsSchema } from "@/lib/project-tags";
import { runProjectTrashAction } from "@/lib/project-trash";
import { rejectInvalidOrigin } from "@/lib/security";
import { readRequestJson } from "@/lib/request-json";
import { projectShareSettings } from "@/lib/share-details";
import { encryptSharePassword } from "@/lib/share-password-crypto";

const shareFields = {
  shareEnabled: z.boolean().optional(),
  shareExpiresAt: z.string().datetime().nullable().optional(),
  sharePassword: z.string().max(64).optional(),
};

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  groupId: z.string().min(1).nullable().optional(),
  collaborationDepartmentIds: collaborationDepartmentIdsSchema.optional(),
  tags: projectTagsSchema.optional(),
  previousTags: projectTagsSchema.optional(),
  isPublic: z.boolean().optional(),
  categoryId: z.string().min(1).nullable().optional(),
  ...shareFields,
});

function invalidShareExpiry(input: z.infer<typeof schema>, currentExpiry: string | Date | null) {
  const expiry = input.shareExpiresAt === undefined && input.shareEnabled === true ? currentExpiry : input.shareExpiresAt;
  return input.shareEnabled !== false && expiry && new Date(expiry).getTime() <= Date.now();
}

function expiryError() {
  return NextResponse.json({ message: "分享截止时间必须晚于当前时间" }, { status: 400 });
}

function tagsLimitError() {
  return NextResponse.json({ message: `最多添加 ${maxProjectTags} 个标签` }, { status: 400 });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { id } = await context.params;
  const unavailable = () => NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404 });
  if (!isDemoMode && !z.uuid().safeParse(id).success) return unavailable();
  const project = await getProjectById(id);
  if (!project) return unavailable();
  const canManage = await canManageProject(user, project);
  const body = await readRequestJson(request);
  if (!canManage) {
    const fields = body && typeof body === "object" ? Object.keys(body) : [];
    if (!fields.length || !fields.every((field) => Object.hasOwn(shareFields, field)) || !(await canViewProject(user, project))) {
      return unavailable();
    }
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ message: parsed.error.issues[0]?.message }, { status: 400 });
  }
  const input = parsed.data;
  const nextTags = (current: string[]) => input.tags && input.previousTags
    ? mergeProjectTagEdits(current, input.previousTags, input.tags)
    : input.tags;

  if (input.groupId) {
    const validGroup = isDemoMode
      ? demoStore.groups.some((group) => group.id === input.groupId && group.ownerId === project.ownerId)
      : Boolean(
          (await query("select 1 from prototype_groups where id = $1 and owner_id = $2", [input.groupId, project.ownerId])).rows[0],
        );
    if (!validGroup) {
      return NextResponse.json({ message: "所选分组不属于原型负责人" }, { status: 400 });
    }
  }

  let categoryName = project.categoryName;
  if (input.isPublic === true) {
    const categoryId = input.categoryId ?? project.categoryId;
    if (isDemoMode) {
      const category = demoStore.categories.find((item) => item.id === categoryId && item.enabled);
      if (!category) {
        return NextResponse.json({ message: "公开原型前必须选择业务分类" }, { status: 400 });
      }
      categoryName = category.name;
    } else {
      const category = await query<{ name: string }>(
        "select name from business_categories where id = $1 and enabled = true",
        [categoryId],
      );
      if (!category.rows[0]) {
        return NextResponse.json({ message: "公开原型前必须选择业务分类" }, { status: 400 });
      }
      categoryName = category.rows[0].name;
    }
  }

  if (isDemoMode) {
    const storedProject = demoStore.projects.find((item) => item.id === project.id);
    if (!storedProject || storedProject.deletedAt) return unavailable();
    let departments: string[] | undefined;
    if (input.collaborationDepartmentIds) {
      try {
        departments = await resolveCollaborationDepartments(user, storedProject, input.collaborationDepartmentIds);
      } catch (error) {
        if (!(error instanceof InvalidCollaborationDepartments)) throw error;
        return NextResponse.json({ message: error.message }, { status: 400 });
      }
    }
    if (storedProject.deletedAt) return unavailable();
    if (invalidShareExpiry(input, storedProject.shareExpiresAt)) return expiryError();
    const tags = nextTags(storedProject.tags ?? []);
    if (tags && tags.length > maxProjectTags) return tagsLimitError();
    if (departments) storedProject.collaborationDepartmentIds = departments;
    if (input.name !== undefined) storedProject.name = input.name;
    if (tags !== undefined) storedProject.tags = tags;
    if (input.groupId !== undefined) storedProject.groupId = input.groupId;
    if (input.categoryId !== undefined) storedProject.categoryId = input.categoryId;
    if (input.isPublic !== undefined) storedProject.isPublic = input.isPublic;
    if (input.shareEnabled !== undefined) storedProject.shareEnabled = input.shareEnabled;
    if (input.shareExpiresAt !== undefined) storedProject.shareExpiresAt = input.shareExpiresAt;
    if (input.sharePassword !== undefined) {
      if (input.sharePassword) demoStore.sharePasswords.set(project.id, input.sharePassword);
      else demoStore.sharePasswords.delete(project.id);
      storedProject.shareHasPassword = Boolean(input.sharePassword);
    }
    if (
      input.shareEnabled !== undefined
      || input.shareExpiresAt !== undefined
      || input.sharePassword !== undefined
    ) {
      storedProject.shareVersion = (storedProject.shareVersion ?? 1) + 1;
    }
    storedProject.categoryName = input.categoryId === null ? null : categoryName;
    storedProject.updatedAt = new Date().toISOString();
    const savedProject = { ...storedProject, sharePassword: demoStore.sharePasswords.get(storedProject.id) ?? null };
    return canManage ? NextResponse.json({ project: savedProject }) : NextResponse.json({ share: projectShareSettings(savedProject) });
  }

  const values: unknown[] = [];
  const assignments = ["updated_at = now()"];
  const add = (column: string, value: unknown) => {
    values.push(value);
    assignments.push(`${column} = $${values.length}`);
  };
  if (input.name !== undefined) add("name", input.name);
  if (input.groupId !== undefined) add("group_id", input.groupId);
  if (input.categoryId !== undefined) add("category_id", input.categoryId);
  if (input.isPublic !== undefined) add("is_public", input.isPublic);
  if (input.shareEnabled !== undefined) add("share_enabled", input.shareEnabled);
  if (input.shareExpiresAt !== undefined) add("share_expires_at", input.shareExpiresAt);
  if (input.sharePassword !== undefined) {
    add("share_password_hash", input.sharePassword ? await hash(input.sharePassword, 10) : null);
    add("share_password_encrypted", input.sharePassword ? encryptSharePassword(input.sharePassword) : null);
  }
  if (
    input.shareEnabled !== undefined
    || input.shareExpiresAt !== undefined
    || input.sharePassword !== undefined
  ) {
    assignments.push("share_version = share_version + 1");
  }
  return withTransaction(async (client) => {
    const actor = await lockActiveProjectActor(client, user);
    if (!actor) return unavailable();
    const { rows: [current] } = await client.query<{
      owner_id: string; department_id: string; tags: string[]; share_expires_at: Date | null;
    }>(
      "select owner_id, department_id, tags, share_expires_at from projects where id = $1 and deleted_at is null for update",
      [project.id],
    );
    if (!current) return unavailable();
    const ownership = { ownerId: current.owner_id, departmentId: current.department_id };
    const allowed = canManage
      ? await canManageProject(actor, ownership, client)
      : await canViewProject(actor, { id, ...ownership }, client);
    if (!allowed) return unavailable();
    if (invalidShareExpiry(input, current.share_expires_at)) return expiryError();
    const tags = nextTags(current.tags ?? []);
    if (tags && tags.length > maxProjectTags) return tagsLimitError();
    if (tags !== undefined) add("tags", tags);
    if (input.collaborationDepartmentIds) {
      const saved = await client.query<{ department_id: string }>(
        "select department_id from project_collaboration_departments where project_id = $1",
        [project.id],
      );
      try {
        const departments = await resolveCollaborationDepartments(
          actor,
          { ...ownership, collaborationDepartmentIds: saved.rows.map((row) => row.department_id) },
          input.collaborationDepartmentIds,
          client,
        );
        await saveCollaborationDepartments(client, project.id, departments);
      } catch (error) {
        if (!(error instanceof InvalidCollaborationDepartments)) throw error;
        return NextResponse.json({ message: error.message }, { status: 400 });
      }
    }
    values.push(project.id);
    await client.query(`update projects set ${assignments.join(", ")} where id = $${values.length}`, values);
    const savedProject = await getProjectById(id, client);
    if (!savedProject) return unavailable();
    return canManage ? NextResponse.json({ project: savedProject }) : NextResponse.json({ share: projectShareSettings(savedProject) });
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { id } = await context.params;
  const result = await runProjectTrashAction(user, id, "trash");
  if (result === "blocked") {
    return NextResponse.json({
      code: "PROJECT_HAS_COLLABORATOR_DOCUMENTS",
      message: "已有其他成员上传或编辑文档，暂时无法删除原型。您可以更新原型，保留已有文档。",
    }, { status: 409 });
  }
  if (result === "unavailable") {
    return NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
