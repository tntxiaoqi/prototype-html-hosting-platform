import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withBasePath } from "@/lib/app-path";
import { query, withTransaction } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import {
  listTemplateBundleIds, readTemplateAsset, readTemplateBundle, removeTemplateBundle, writeTemplateBundle,
} from "@/lib/file-storage";
import type { PrototypeUpload } from "@/lib/prototype-upload";
import { getPlatformStorageBudget, lockPlatformStorage } from "@/lib/storage-budget";
import { canManageTemplates, type TemplateSummary } from "@/lib/template-types";
import type { UserProfile } from "@/lib/types";

type TemplateRecord = TemplateSummary & { bundleId: string; entryPath: string };
type TemplateRow = Omit<TemplateRecord, "createdAt" | "updatedAt" | "fileSize" | "previewUrl"> & {
  createdAt: Date;
  updatedAt: Date;
  fileSize: string;
};
type TemplateFields = { name: string; description: string };

const templateColumns = `id, name, description, source_kind as "sourceKind", source_name as "sourceName",
  file_size as "fileSize", created_at as "createdAt", updated_at as "updatedAt",
  bundle_id as "bundleId", preview_status as "previewStatus"`;

export function templateScreenshotUrl(id: string, bundleId: string) {
  return withBasePath(`/api/templates/${id}/screenshot?v=${bundleId}`);
}

function mapSummary(row: Omit<TemplateRow, "entryPath">): TemplateSummary {
  const { id, name, description, sourceKind, sourceName, fileSize, createdAt, updatedAt, previewStatus, bundleId } = row;
  return {
    id, name, description, sourceKind, sourceName, previewStatus, fileSize: Number(fileSize),
    createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(),
    previewUrl: previewStatus === "ready" ? templateScreenshotUrl(id, bundleId) : null,
  };
}

export async function listTemplates() {
  if (isDemoMode) {
    return Array.from(demoStore.templates.values(), (template) => template.summary).reverse()
      .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  }
  const { rows } = await query<Omit<TemplateRow, "entryPath">>(
    `select ${templateColumns} from prototype_templates order by updated_at desc, id desc`,
  );
  return rows.map(mapSummary);
}

export async function getTemplate(id: string, client?: PoolClient): Promise<TemplateRecord | null> {
  if (!z.uuid().safeParse(id).success) return null;
  if (isDemoMode) {
    const template = demoStore.templates.get(id.toLowerCase());
    return template ? { ...template.summary, bundleId: template.bundleId, entryPath: template.entryPath } : null;
  }
  const sql = `select ${templateColumns}, entry_path as "entryPath" from prototype_templates where id = $1`;
  const { rows: [row] } = client
    ? await client.query<TemplateRow>(`${sql} for share`, [id])
    : await query<TemplateRow>(sql, [id]);
  return row ? { ...mapSummary(row), bundleId: row.bundleId, entryPath: row.entryPath } : null;
}

// Hold the database row while reading its files so a replacement cannot retire the bundle mid-read.
export async function withTemplateFiles<T>(id: string, read: (template: TemplateRecord) => Promise<T>) {
  async function load(client?: PoolClient) {
    const template = await getTemplate(id, client);
    return template ? read(template) : null;
  }
  return isDemoMode ? load() : withTransaction(load);
}

export async function getTemplateScreenshot(id: string, bundleId: string | null) {
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(bundleId).success) return null;
  if (isDemoMode) {
    const template = demoStore.templates.get(id.toLowerCase());
    return template?.bundleId === bundleId ? template.previewImage ?? null : null;
  }
  const { rows: [row] } = await query<{ image: Buffer }>(
    "select preview_image as image from prototype_templates where id = $1 and bundle_id = $2", [id, bundleId],
  );
  return row?.image ?? null;
}

export class TemplateWriteError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function assertTemplateManager(actor: UserProfile, client?: PoolClient) {
  const user = client
    ? (await client.query<Pick<UserProfile, "role">>(
        "select role from users where id = $1 and status = 'active' and not must_change_password for share",
        [actor.id],
      )).rows[0]
    : demoStore.users.find((user) => user.id === actor.id && user.status === "active" && !user.mustChangePassword);
  if (!user || !canManageTemplates(user.role)) throw new TemplateWriteError("仅管理员可以管理模板", 403);
}

async function assertUploadSpace(fileSize: number, client?: PoolClient) {
  const { uploadAvailableBytes } = await getPlatformStorageBudget(client);
  if (fileSize > uploadAvailableBytes) throw new TemplateWriteError("平台存储已达到安全阈值", 413);
}

function demoBundle(summary: TemplateSummary, bundleId: string, upload: PrototypeUpload) {
  return {
    summary, bundleId, entryPath: upload.entryPath,
    files: new Map(upload.assets.map(({ path, content }) => [path, content])),
    previewAttempts: 0, previewNextAttemptAt: Date.now(),
  };
}

export async function createTemplate(
  actor: UserProfile,
  fields: TemplateFields,
  upload: PrototypeUpload,
): Promise<TemplateSummary> {
  const id = randomUUID();
  const { sourceKind, sourceName, entryPath, totalSize: fileSize, assets } = upload;
  const name = fields.name || upload.suggestedName.trim() || "未命名模板";
  const { description } = fields;

  if (isDemoMode) {
    await assertUploadSpace(fileSize);
    await assertTemplateManager(actor);
    const now = new Date().toISOString();
    const summary: TemplateSummary = {
      id, name, description, sourceKind, sourceName, fileSize, createdAt: now, updatedAt: now,
      previewStatus: "pending", previewUrl: null,
    };
    demoStore.templates.set(id, demoBundle(summary, id, upload));
    return summary;
  }

  return withTransaction(async (client) => {
    await lockPlatformStorage(client);
    await assertTemplateManager(actor, client);
    await assertUploadSpace(fileSize, client);
    try {
      await writeTemplateBundle(id, assets);
      const { rows: [row] } = await client.query<Omit<TemplateRow, "entryPath">>(
        `insert into prototype_templates (id, name, description, source_kind, source_name, entry_path, file_size, uploaded_by, bundle_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $1) returning ${templateColumns}`,
        [id, name, description, sourceKind, sourceName, entryPath, fileSize, actor.id],
      );
      return mapSummary(row);
    } catch (error) {
      await removeTemplateBundle(id).catch((cleanupError) => console.error("模板文件清理失败", id, cleanupError));
      throw error;
    }
  });
}

export async function editTemplate(actor: UserProfile, id: string, fields: TemplateFields) {
  if (!z.uuid().safeParse(id).success) return null;
  if (isDemoMode) {
    await assertTemplateManager(actor);
    const template = demoStore.templates.get(id.toLowerCase());
    if (!template) return null;
    template.summary = { ...template.summary, ...fields, updatedAt: new Date().toISOString() };
    return template.summary;
  }
  return withTransaction(async (client) => {
    await assertTemplateManager(actor, client);
    const { rows: [row] } = await client.query<Omit<TemplateRow, "entryPath">>(
      `update prototype_templates set name = $2, description = $3, updated_at = clock_timestamp()
       where id = $1 returning ${templateColumns}`, [id, fields.name, fields.description],
    );
    return row ? mapSummary(row) : null;
  });
}

export async function replaceTemplateFile(actor: UserProfile, id: string, upload: PrototypeUpload) {
  if (!z.uuid().safeParse(id).success) return null;
  const bundleId = randomUUID();
  const { sourceKind, sourceName, entryPath, totalSize: fileSize, assets } = upload;
  if (isDemoMode) {
    await assertUploadSpace(fileSize);
    await assertTemplateManager(actor);
    const template = demoStore.templates.get(id.toLowerCase());
    if (!template) return null;
    const summary: TemplateSummary = {
      ...template.summary, sourceKind, sourceName, fileSize, updatedAt: new Date().toISOString(),
      previewStatus: "pending", previewUrl: null,
    };
    demoStore.templates.set(template.summary.id, demoBundle(summary, bundleId, upload));
    return summary;
  }

  const swapped = await withTransaction(async (client) => {
    await lockPlatformStorage(client);
    await assertTemplateManager(actor, client);
    await assertUploadSpace(fileSize, client);
    try {
      await writeTemplateBundle(bundleId, assets);
      const { rows: [current] } = await client.query<{ bundleId: string }>(
        'select bundle_id as "bundleId" from prototype_templates where id = $1 for update', [id],
      );
      if (!current) {
        await removeTemplateBundle(bundleId)
          .catch((error) => console.error("模板文件清理失败", bundleId, error));
        return null;
      }
      const { rows: [row] } = await client.query<Omit<TemplateRow, "entryPath">>(
        `update prototype_templates set bundle_id = $2, source_kind = $3, source_name = $4, entry_path = $5,
           file_size = $6, updated_at = clock_timestamp(), preview_status = 'pending', preview_image = null,
           preview_attempts = 0, preview_next_attempt_at = clock_timestamp()
         where id = $1 returning ${templateColumns}`,
        [id, bundleId, sourceKind, sourceName, entryPath, fileSize],
      );
      return { summary: mapSummary(row), previousBundleId: current.bundleId };
    } catch (error) {
      await removeTemplateBundle(bundleId).catch((cleanupError) => console.error("模板文件清理失败", bundleId, cleanupError));
      throw error;
    }
  });
  if (!swapped) return null;
  await removeTemplateBundle(swapped.previousBundleId)
    .catch((error) => console.error("模板文件清理失败", swapped.previousBundleId, error));
  return swapped.summary;
}

export async function deleteTemplate(actor: UserProfile, id: string) {
  if (!z.uuid().safeParse(id).success) return false;
  if (isDemoMode) {
    await assertTemplateManager(actor);
    return demoStore.templates.delete(id.toLowerCase());
  }

  const deletedBundleId = await withTransaction(async (client) => {
    await assertTemplateManager(actor, client);
    const { rows: [row] } = await client.query<{ bundleId: string }>(
      'delete from prototype_templates where id = $1 returning bundle_id as "bundleId"', [id],
    );
    return row?.bundleId;
  });
  if (deletedBundleId) {
    await removeTemplateBundle(deletedBundleId).catch((error) => console.error("模板文件清理失败", deletedBundleId, error));
  }
  return Boolean(deletedBundleId);
}

export async function getTemplateAsset(template: TemplateRecord, path: string): Promise<Uint8Array> {
  if (!isDemoMode) return readTemplateAsset(template.bundleId, template.entryPath, path);
  const current = demoStore.templates.get(template.id);
  const content = current?.bundleId === template.bundleId ? current.files.get(path) : undefined;
  if (!content) throw new Error("模板资源不存在");
  return content;
}

export async function getTemplateBundle(template: TemplateRecord) {
  if (!isDemoMode) return readTemplateBundle(template.bundleId);
  const current = demoStore.templates.get(template.id);
  const files = current?.bundleId === template.bundleId ? current.files : undefined;
  if (!files) throw new Error("模板不存在");
  return Array.from(files, ([path, content]) => ({ path, content }));
}

declare global {
  var __prototypeTemplateCleanupStarted: boolean | undefined;
}

export function startTemplateCleanup() {
  if (globalThis.__prototypeTemplateCleanupStarted) return;
  globalThis.__prototypeTemplateCleanupStarted = true;
  async function clean() {
    try {
      // Share the upload lock so an in-progress bundle cannot be mistaken for an orphan.
      await withTransaction(async (client) => {
        await lockPlatformStorage(client);
        const directories = await listTemplateBundleIds();
        if (!directories.length) return;
        const { rows } = await client.query<{ bundleId: string }>('select bundle_id as "bundleId" from prototype_templates');
        const activeIds = new Set(rows.map(({ bundleId }) => bundleId));
        for (const id of directories) {
          if (activeIds.has(id)) continue;
          await removeTemplateBundle(id).catch((error) => console.error("模板文件清理失败", id, error));
        }
      });
    } catch (error) {
      console.error("无法清理模板文件", error);
    } finally {
      setTimeout(() => void clean(), 15 * 60 * 1000).unref();
    }
  }
  void clean();
}
