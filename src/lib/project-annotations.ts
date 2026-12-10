import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withBasePath } from "@/lib/app-path";
import { createAnnotationMentionNotifications } from "@/lib/annotation-mention-notifications";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { canViewProject } from "@/lib/project-permission";
import { getVersionProject } from "@/lib/version-history";
import { readUploadForm } from "@/lib/upload-form";
import { annotationAnchor, annotationMention, maxAnnotationImageBytes, type AnnotationMention, type ProjectAnnotation } from "@/lib/project-annotation-types";

export { annotationAnchor };

const body = z.object({
  title: z.string().trim().max(120).default(""),
  text: z.string().trim().max(5000).default(""),
  version: z.number().int().positive().max(2147483647),
  anchor: annotationAnchor,
  mode: z.enum(["text", "image"]).optional(),
  removeImage: z.boolean().default(false),
  revision: z.number().int().positive().max(2147483647).optional(),
  id: z.uuid().optional(),
  mentions: z.array(annotationMention).optional(),
});

export class AnnotationError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function readAnnotationForm(request: Request) {
  const invalid = () => new AnnotationError("标注内容或图片格式无效", 400);
  const tooLarge = () => new AnnotationError("图片最大为 10 MiB", 413);
  const form = await readUploadForm(request, maxAnnotationImageBytes + 64 * 1024, tooLarge, invalid);
  const metadata = form.get("annotation");
  if (typeof metadata !== "string" || metadata.length > 24_000) throw invalid();
  let parsed: unknown;
  try { parsed = JSON.parse(metadata); } catch { throw invalid(); }
  const input = body.safeParse(parsed);
  if (!input.success) throw invalid();
  let previousEnd = 0;
  for (const { start, end, name, userId } of input.data.mentions ?? []) {
    if (start < previousEnd || end <= start || input.data.text.slice(start, end) !== "@" + name ||
        end > input.data.text.length || (!isDemoMode && !z.uuid().safeParse(userId).success)) throw invalid();
    previousEnd = end;
  }
  const file = form.get("image");
  if (file === null) return { input: input.data, image: null };
  if (!(file instanceof File)) throw invalid();
  if (file.size > maxAnnotationImageBytes) throw tooLarge();
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "image/png"
    : bytes.subarray(0, 3).toString("hex") === "ffd8ff" ? "image/jpeg"
    : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? "image/webp" : null;
  if (!type) throw invalid();
  return { input: input.data, image: { bytes, type } };
}

const missing = () => new AnnotationError("标注或原型不存在，或你没有查看权限", 404);
type AnnotationForm = Awaited<ReturnType<typeof readAnnotationForm>>;
type Image = NonNullable<AnnotationForm["image"]>;
type Stored = Omit<ProjectAnnotation, "canEdit" | "imageUrl"> & { authorId: string | null; hasImage: boolean };
type DemoRecord = Stored & { image: Image | null; deletedAt?: number };
const demoRecords = new WeakMap<object, Map<string, DemoRecord[]>>();

function demoAnnotations(projectId: string) {
  let projects = demoRecords.get(demoStore.htmlFiles);
  if (!projects) demoRecords.set(demoStore.htmlFiles, projects = new Map());
  let notes = projects.get(projectId);
  if (!notes) projects.set(projectId, notes = []);
  return notes;
}

function present(record: Stored, projectId: string, actorId: string): ProjectAnnotation {
  const { id, number, version, mode, anchor, title, text, mentions, authorName, revision } = record;
  return {
    id, number: Number(number), version, mode, anchor, title, text, mentions, authorName, revision,
    canEdit: record.authorId === actorId,
    imageUrl: record.hasImage ? withBasePath("/api/projects/" + encodeURIComponent(projectId) + "/annotations/" + id + "/image?r=" + revision) : null,
  };
}

const columns = 'id, number, author_id as "authorId", author_name as "authorName", version, mode, anchor, title, text, mentions, (image_type is not null) as "hasImage", revision';
const undoSeconds = 30;

export async function withProjectAnnotations<T>(projectId: string, work: (access: {
  actor: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  project: NonNullable<Awaited<ReturnType<typeof getProjectById>>>;
  client?: PoolClient;
}) => Promise<T>) {
  const actor = await getCurrentUser();
  if (!actor) throw new AnnotationError("请先登录", 401);
  if (!isDemoMode && !z.uuid().safeParse(projectId).success) throw missing();
  const project = await getProjectById(projectId);
  if (!project) throw missing();
  if (isDemoMode) {
    if (!await canViewProject(actor, project)) throw missing();
    return work({ actor, project });
  }
  return withTransaction(async (client) => {
    const { rows: [user] } = await client.query<{ role: typeof actor.role; department_id: string }>(
      "select role, department_id from users where id = $1 and status = 'active' and not must_change_password for share", [actor.id],
    );
    const { rows: [current] } = await client.query<{ owner_id: string; department_id: string }>(
      "select owner_id, department_id from projects where id = $1 and deleted_at is null for share", [projectId],
    );
    if (!user || !current) throw missing();
    const lockedActor = { ...actor, role: user.role, departmentId: user.department_id };
    const lockedProject = { ...project, ownerId: current.owner_id, departmentId: current.department_id };
    if (!await canViewProject(lockedActor, lockedProject, client)) throw missing();
    return work({ actor: lockedActor, project: lockedProject, client });
  });
}

export async function listProjectAnnotations(projectId: string, version: number) {
  return withProjectAnnotations(projectId, async ({ actor, project, client }) => {
    if (!await getVersionProject(project, version, client)) throw missing();
    const rows = client
      ? (await client.query<Stored>("select " + columns + " from project_annotations where project_id = $1 and version <= $2 and deleted_at is null order by number", [projectId, version])).rows
      : demoAnnotations(projectId).filter((note) => note.version <= version && !note.deletedAt);
    return rows.map((note) => present(note, projectId, actor.id));
  });
}

type MentionCandidate = { id: string; name: string; account: string; departmentName: string };

export async function listAnnotationMentionCandidates(projectId: string, query: string): Promise<MentionCandidate[]> {
  const search = query.trim();
  if (search.length > 80 || search.includes("\0")) throw new AnnotationError("姓名搜索词无效", 400);
  return withProjectAnnotations(projectId, async ({ client }) => {
    if (client) {
      const { rows } = await client.query<MentionCandidate>(
        `select u.id, u.name, u.account::text, d.name as "departmentName"
           from users u join departments d on d.id = u.department_id
          where u.status = 'active' and ($1 = '' or strpos(lower(u.name), lower($1)) > 0)
          order by (strpos(lower(u.name), lower($1)) = 1) desc, u.name, u.account
          limit 10`,
        [search],
      );
      return rows;
    }
    const needle = search.toLowerCase();
    return demoStore.users
      .filter((user) => user.status === "active" && user.name.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(needle)) - Number(a.name.toLowerCase().startsWith(needle)) ||
        a.name.localeCompare(b.name, "zh-CN") || a.account.localeCompare(b.account))
      .slice(0, 10)
      .map(({ id, name, account, departmentId, departmentName }) => ({
        id, name, account, departmentName: demoStore.departments.find((department) => department.id === departmentId)?.name ?? departmentName,
      }));
  });
}

async function validateMentionRecipients(mentions: AnnotationMention[], existing: Stored | undefined, client?: PoolClient) {
  const previous = new Set((existing?.mentions ?? []).map(({ userId, name }) => userId + ":" + name));
  const added = mentions.filter(({ userId, name }) => !previous.has(userId + ":" + name));
  const newRecipientIds = [...new Set(added.map(({ userId }) => userId))];
  if (!newRecipientIds.length) return newRecipientIds;
  const users = client
    ? (await client.query<{ id: string; name: string }>(
      "select id, name from users where id = any($1::uuid[]) and status = 'active' order by id for share",
      [newRecipientIds],
    )).rows
    : demoStore.users.filter((user) => user.status === "active" && newRecipientIds.includes(user.id));
  const names = new Map(users.map(({ id, name }) => [id, name]));
  if (added.some(({ userId, name }) => names.get(userId) !== name)) {
    throw new AnnotationError("提及的人员信息已变更，请重新选择", 409);
  }
  const previousIds = new Set((existing?.mentions ?? []).map(({ userId }) => userId));
  return newRecipientIds.filter((id) => !previousIds.has(id));
}

export async function saveProjectAnnotation(projectId: string, request: Request, annotationId?: string) {
  if (annotationId && !z.uuid().safeParse(annotationId).success) throw missing();
  // Check project access before reading an attachment, and again in the write transaction.
  await withProjectAnnotations(projectId, async () => undefined);
  const { input, image } = await readAnnotationForm(request);
  return withProjectAnnotations(projectId, async ({ actor, project, client }) => {
    const demo = client ? null : demoAnnotations(projectId);
    let existing: Stored | undefined;
    if (annotationId) {
      existing = client
        ? (await client.query<Stored>("select " + columns + " from project_annotations where project_id = $1 and id = $2 and author_id = $3 and deleted_at is null for update", [projectId, annotationId, actor.id])).rows[0]
        : demo?.find((note) => note.id === annotationId && note.authorId === actor.id && !note.deletedAt);
      if (!existing) throw missing();
      if (existing.revision !== input.revision) throw new AnnotationError("标注已更新，请刷新后重试", 409);
    } else {
      if (input.id) {
        const retry = client ? (await client.query<Stored>(
          "select " + columns + " from project_annotations where id = $1 and project_id = $2 and author_id = $3 and deleted_at is null",
          [input.id, projectId, actor.id],
        )).rows[0] : demo?.find((note) => note.id === input.id && note.authorId === actor.id && !note.deletedAt);
        if (retry) return present(retry, projectId, actor.id);
      }
      if (!await getVersionProject(project, input.version, client)) throw missing();
    }
    const hasImage = Boolean(image || (existing?.hasImage && !input.removeImage));
    const mode = input.mode ?? (hasImage || input.title ? "image" : existing?.mode ?? "text");
    if (!input.title && !input.text && !hasImage) throw new AnnotationError("请输入标注内容或添加图片", 400);
    const mentions = input.mentions ?? (existing?.text === input.text ? existing.mentions : []);
    const recipients = await validateMentionRecipients(mentions, existing, client);
    let saved: Stored;
    if (client && existing) {
      const replaceImage = Boolean(image || input.removeImage);
      const result = await client.query<Stored>(
        `update project_annotations set title = $2, text = $3,
            image_type = case when $4 then $5 else image_type end,
            image_bytes = case when $4 then $6 else image_bytes end, mode = $7, mentions = $8::jsonb, revision = revision + 1
          where id = $1 returning ${columns}`,
        [existing.id, input.title, input.text, replaceImage, image?.type ?? null, image?.bytes ?? null, mode, JSON.stringify(mentions)],
      );
      saved = result.rows[0];
    } else if (client) {
      const result = await client.query<Stored>(
        `insert into project_annotations (id, project_id, author_id, author_name, version, anchor, title, text, image_type, image_bytes, mode, mentions)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
         on conflict (id) do nothing returning ${columns}`,
        [input.id ?? randomUUID(), projectId, actor.id, actor.name, input.version, input.anchor, input.title, input.text, image?.type ?? null, image?.bytes ?? null, mode, JSON.stringify(mentions)],
      );
      if (!result.rowCount) {
        const retry = (await client.query<Stored>(
          "select " + columns + " from project_annotations where id = $1 and project_id = $2 and author_id = $3 and deleted_at is null",
          [input.id, projectId, actor.id],
        )).rows[0];
        if (!retry) throw new AnnotationError("标注编号冲突，请重新添加", 409);
        return present(retry, projectId, actor.id);
      }
      saved = result.rows[0];
    } else {
      const retry = !existing && demo!.find((note) => note.id === input.id);
      if (retry) {
        if (retry.authorId !== actor.id || retry.deletedAt) throw new AnnotationError("标注编号冲突，请重新添加", 409);
        return present(retry, projectId, actor.id);
      }
      const record = existing ? demo!.find((note) => note.id === existing.id)! : {
        id: input.id ?? randomUUID(), number: Math.max(0, ...demo!.map((note) => note.number)) + 1, version: input.version,
        anchor: input.anchor, authorId: actor.id, authorName: actor.name, image: null, revision: 0,
        title: "", text: "", mentions: [], hasImage: false, mode,
      };
      Object.assign(record, { title: input.title, text: input.text, mentions, hasImage, mode, revision: record.revision + 1 });
      if (image || input.removeImage) record.image = image;
      if (!existing) demo!.push(record);
      saved = record;
    }
    await createAnnotationMentionNotifications(client, { projectId, annotationId: saved.id, version: saved.version, recipients });
    return present(saved, projectId, actor.id);
  });
}

export async function deleteProjectAnnotation(projectId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw missing();
  return withProjectAnnotations(projectId, async ({ actor, client }) => {
    if (client) {
      await client.query("delete from project_annotations where project_id = $1 and deleted_at <= now() - $2::int * interval '1 second'", [projectId, undoSeconds]);
      const result = await client.query(
        "update project_annotations set deleted_at = now() where project_id = $1 and id = $2 and author_id = $3 and deleted_at is null",
        [projectId, id, actor.id],
      );
      if (!result.rowCount) throw missing();
    } else {
      const notes = demoAnnotations(projectId);
      const note = notes.find((item) => item.id === id && item.authorId === actor.id && !item.deletedAt);
      if (!note) throw missing();
      note.deletedAt = Date.now();
    }
  });
}

export async function restoreProjectAnnotation(projectId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw missing();
  return withProjectAnnotations(projectId, async ({ actor, client }) => {
    const note = client ? (await client.query<Stored>(
      "update project_annotations set deleted_at = null where project_id = $1 and id = $2 and author_id = $3 " +
      "and deleted_at > now() - $4::int * interval '1 second' returning " + columns, [projectId, id, actor.id, undoSeconds],
    )).rows[0] : demoAnnotations(projectId).find((record) =>
      record.id === id && record.authorId === actor.id && (record.deletedAt ?? 0) > Date.now() - undoSeconds * 1000,
    );
    if (!note) throw missing();
    if ("deletedAt" in note) delete note.deletedAt;
    return present(note, projectId, actor.id);
  });
}

export async function readProjectAnnotationImage(projectId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw missing();
  return withProjectAnnotations(projectId, async ({ client }) => {
    const image = client
      ? (await client.query<Image>("select image_type as type, image_bytes as bytes from project_annotations where project_id = $1 and id = $2 and image_type is not null and deleted_at is null", [projectId, id])).rows[0]
      : demoAnnotations(projectId).find((note) => note.id === id && !note.deletedAt)?.image;
    if (!image) throw missing();
    return image;
  });
}
