import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { canViewProject, lockActiveProjectActor } from "@/lib/project-permission";
import { maxProjectTags, projectTagsSchema } from "@/lib/project-tags";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";

const schema = z.strictObject({ tags: projectTagsSchema });

function unavailable() {
  return NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404 });
}

async function appendTags(body: unknown, currentTags: string[], save: (tags: string[]) => Promise<void> | void) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ message: parsed.error.issues[0]?.message }, { status: 400 });
  const tags = [...new Set([...currentTags, ...parsed.data.tags])];
  if (tags.length > maxProjectTags) {
    return NextResponse.json({ message: `最多添加 ${maxProjectTags} 个标签` }, { status: 400 });
  }
  if (tags.length > currentTags.length) await save(tags);
  return NextResponse.json({ tags });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });

  const { id } = await context.params;
  const body = await readRequestJson(request);
  if (isDemoMode) {
    const project = demoStore.projects.find((item) => item.id === id);
    if (!project || !(await canViewProject(user, project)) || project.deletedAt) return unavailable();
    return appendTags(body, project.tags ?? [], (tags) => {
      project.tags = tags;
      project.updatedAt = new Date().toISOString();
    });
  }
  if (!z.uuid().safeParse(id).success) return unavailable();
  return withTransaction(async (client) => {
    const actor = await lockActiveProjectActor(client, user);
    if (!actor) return unavailable();
    const { rows: [project] } = await client.query<{ id: string; ownerId: string; departmentId: string; tags: string[] }>(
      `select id, owner_id as "ownerId", department_id as "departmentId", tags
         from projects where id = $1 and deleted_at is null for update`,
      [id],
    );
    if (!project || !(await canViewProject(actor, project, client))) return unavailable();
    return appendTags(body, project.tags ?? [], async (tags) => {
      await client.query("update projects set tags = $1, updated_at = now() where id = $2", [tags, id]);
    });
  });
}
