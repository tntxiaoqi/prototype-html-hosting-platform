import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import {
  attachDocumentImages, documentContentImageIds, imageUnavailable, loadDocumentImage, releaseDocumentImages, storeDocumentImage,
} from "@/lib/project-document-images";
import { enqueueDocumentNotification } from "@/lib/document-notifications";
import { isDemoMode } from "@/lib/env";
import { getRecordedPublication, PublicationError, recordPublication } from "@/lib/mcp-publication";
import {
  deleteDemoDocument, demoProjectContext, followDemoDocument, getDemoDocument, listDemoDocuments, saveDemoDocument,
} from "@/lib/project-documents-demo";
import {
  applyDocumentFields, DocumentError, documentUnavailable, documentVersionUnavailable, documentVersionSchema,
  nextDocumentVersion, parseDocumentSave, projectUnavailable, requireDocumentDeletionPermission,
  requireExpectedDocumentVersion, requireMultipleDocumentVersions, sameDocumentContent, type DocumentSaveInput,
} from "@/lib/project-document-input";
import {
  documentImageMimeType, documentNameKey, type DocumentContent, type DocumentDetail, type DocumentKind, type DocumentList, type DocumentSummary, type DocumentVersion,
} from "@/lib/project-document-types";
import { canManageProject, canViewProject } from "@/lib/project-permission";
import type { UserProfile } from "@/lib/types";

export { DocumentError } from "@/lib/project-document-input";

export async function saveImageForActor(actor: UserProfile, projectId: string, image: Parameters<typeof storeDocumentImage>[1]) {
  if (isDemoMode) {
    await demoProjectContext(actor, projectId);
    return storeDocumentImage(projectId, image);
  }
  return withDocumentProject(actor, { projectId }, true, (client) => storeDocumentImage(projectId, image, client));
}

export async function getImageForActor(actor: UserProfile, projectId: string, imageId: string) {
  if (!z.uuid().safeParse(imageId).success) {
    throw new DocumentError("图片不存在", 404, "DOCUMENT_IMAGE_NOT_FOUND");
  }
  if (isDemoMode) {
    await demoProjectContext(actor, projectId);
    return loadDocumentImage(projectId, imageId);
  }
  return withDocumentProject(actor, { projectId }, false, (client) => loadDocumentImage(projectId, imageId, client));
}

interface ProjectRow {
  id: string;
  departmentId: string;
  ownerId: string;
  name: string;
}

interface DocumentRow {
  id: string;
  createdBy: string | null;
  currentVersion: number;
  lastVersion: number;
  following: boolean;
}

interface VersionRow extends DocumentContent {
  version: number;
  kind: DocumentKind;
  tags: string[];
  editedBy: string;
  editedAt: Date;
}

const documentColumns = `d.id, d.created_by as "createdBy", d.current_version as "currentVersion",
  d.last_version as "lastVersion",
  exists (select 1 from project_document_follows f where f.document_id = d.id and f.user_id = $2) as following`;
const versionColumns = `v.version, v.name, v.kind, v.tags, v.format,
  v.edited_by_name as "editedBy", v.edited_at as "editedAt"`;
const contentColumns = `v.markdown, v.external_url as "externalUrl", v.description, v.html, v.image_id as "imageId", v.image_ids as "imageIds"`;

function versionSummary(row: Pick<VersionRow, "version" | "editedBy" | "editedAt">): DocumentVersion {
  return { version: row.version, editedBy: row.editedBy, editedAt: row.editedAt.toISOString() };
}

function documentSummary(doc: DocumentRow, row: Pick<VersionRow, "version" | "name" | "kind" | "format" | "tags" | "editedBy" | "editedAt">, actor: UserProfile, canManage: boolean): DocumentSummary {
  return {
    ...versionSummary(row),
    id: doc.id,
    name: row.name,
    kind: row.kind,
    format: row.format,
    tags: row.tags,
    canDelete: canManage || doc.createdBy === actor.id,
    canShare: canManage,
    following: doc.following,
  };
}

export async function withDocumentProject<T>(
  actor: UserProfile,
  target: { projectId?: string; documentId?: string },
  write: boolean,
  work: (client: PoolClient, user: UserProfile, project: ProjectRow, canManage: boolean) => Promise<T>,
) {
  if (target.projectId !== undefined && !z.uuid().safeParse(target.projectId).success) throw projectUnavailable();
  if (target.documentId !== undefined && !z.uuid().safeParse(target.documentId).success) throw documentUnavailable();

  return withTransaction(async (client) => {
    const { rows: [profile] } = await client.query<Pick<UserProfile, "name" | "departmentId" | "role">>(
      `select name, department_id as "departmentId", role from users
        where id = $1 and status = 'active' and not must_change_password for share`,
      [actor.id],
    );
    if (!profile) throw new DocumentError("请先登录", 401, "UNAUTHORIZED");
    const user = { ...actor, ...profile };
    let projectId = target.projectId;
    if (!projectId && target.documentId) {
      const { rows: [doc] } = await client.query<{ project_id: string }>(
        "select project_id from project_documents where id = $1 and deleted_at is null", [target.documentId],
      );
      if (!doc) throw documentUnavailable();
      projectId = doc.project_id;
    }
    const { rows: [project] } = await client.query<ProjectRow>(
      `select id, name, department_id as "departmentId", owner_id as "ownerId"
         from projects where id = $1 and deleted_at is null ${write ? "for update" : "for share"}`,
      [projectId],
    );
    if (!project || !(await canViewProject(user, project, client))) {
      throw target.projectId ? projectUnavailable() : documentUnavailable();
    }
    return work(client, user, project, await canManageProject(user, project, client));
  });
}

async function findDocument(
  client: PoolClient, projectId: string, actorId: string, by: { id: string } | { nameKey: string },
) {
  const { rows: [doc] } = await client.query<DocumentRow>(
    `select ${documentColumns}
       from project_documents d
      where d.project_id = $1 and d.deleted_at is null and ${"id" in by ? "d.id" : "d.name_key"} = $3`,
    [projectId, actorId, "id" in by ? by.id : by.nameKey],
  );
  return doc;
}

async function requireDocument(client: PoolClient, projectId: string, actorId: string, id: string) {
  const doc = await findDocument(client, projectId, actorId, { id });
  if (!doc) throw documentUnavailable();
  return doc;
}

async function loadVersion(client: PoolClient, documentId: string, version: number) {
  const { rows: [row] } = await client.query<VersionRow>(
    `select ${versionColumns}, ${contentColumns} from project_document_versions v
      where v.document_id = $1 and v.version = $2`, [documentId, version],
  );
  if (!row) throw documentVersionUnavailable();
  return row;
}

async function loadVersions(client: PoolClient, documentId: string) {
  const { rows } = await client.query<Pick<VersionRow, "version" | "editedBy" | "editedAt">>(
    `select version, edited_by_name as "editedBy", edited_at as "editedAt"
       from project_document_versions where document_id = $1 order by version desc`, [documentId],
  );
  return rows.map(versionSummary);
}

async function getDetail(
  client: PoolClient, projectId: string, actor: UserProfile, doc: DocumentRow, row: VersionRow, canManage: boolean,
): Promise<DocumentDetail> {
  return {
    ...documentSummary(doc, row, actor, canManage),
    projectId,
    currentVersion: doc.currentVersion,
    markdown: row.markdown,
    externalUrl: row.externalUrl,
    description: row.description,
    html: row.html,
    imageId: row.imageId,
    imageIds: row.imageIds,
    versions: await loadVersions(client, doc.id),
  };
}

export function listDocumentsForActor(actor: UserProfile, projectId: string): Promise<DocumentList> {
  if (isDemoMode) return listDemoDocuments(actor, projectId);
  return withDocumentProject(actor, { projectId }, false, async (client, user, project, canManage) => {
    const { rows } = await client.query<DocumentRow & Pick<VersionRow, "version" | "name" | "kind" | "format" | "tags" | "editedBy" | "editedAt">>(
      `select ${documentColumns}, ${versionColumns}
         from project_documents d
         join project_document_versions v on v.document_id = d.id and v.version = d.current_version
        where d.project_id = $1 and d.deleted_at is null
        order by v.edited_at desc, v.name, d.id`, [project.id, user.id],
    );
    return {
      documents: rows.map((row) => documentSummary(row, row, user, canManage)),
      projectName: project.name,
      canEdit: true,
      tags: Array.from(new Set(rows.flatMap((row) => row.tags))).sort(),
    };
  });
}

export function getDocumentForActor(actor: UserProfile, documentId: string, projectId?: string, version?: number) {
  if (version !== undefined && !documentVersionSchema.safeParse(version).success) throw documentVersionUnavailable();
  if (isDemoMode) return getDemoDocument(actor, documentId, projectId, version);
  return withDocumentProject(actor, { projectId, documentId }, false, async (client, user, project, canManage) => {
    const doc = await requireDocument(client, project.id, user.id, documentId);
    const row = await loadVersion(client, doc.id, version ?? doc.currentVersion);
    return getDetail(client, project.id, user, doc, row, canManage);
  });
}

export function getVersionImageForActor(actor: UserProfile, documentId: string, version: number, imageId: string) {
  return withDocumentProject(actor, { documentId }, false, async (client, user, project) => {
    const doc = await requireDocument(client, project.id, user.id, documentId);
    const content = await loadVersion(client, doc.id, version);
    if (!documentContentImageIds(content, project.id).includes(imageId)) throw imageUnavailable();
    return loadDocumentImage(project.id, imageId, client);
  });
}

export async function saveDocumentForActor(actor: UserProfile, input: DocumentSaveInput) {
  const data = parseDocumentSave(input);
  if (!input.documentId && (!input.projectId || data.name === undefined)) {
    throw new DocumentError("请填写文档名称", 400, "INVALID_DOCUMENT_NAME");
  }
  // Keep the serialized fields stable for existing MCP operation records.
  const { format, externalUrl, name, kind, tags, markdown, expectedVersion, description, html, imageIds } = data;
  const uploadedImages = input.uploadedImages;
  if (uploadedImages && (format !== "image" || imageIds !== undefined || !uploadedImages.length)) {
    throw new DocumentError("文档格式与上传图片不一致", 400, "INVALID_DOCUMENT_IMAGE");
  }
  const markdownData = { name, kind, tags, markdown, expectedVersion };
  const operationData = format === "markdown" ? markdownData : {
    name, kind, tags, expectedVersion, format, externalUrl, description, html, imageIds,
    uploads: uploadedImages?.map(({ bytes, mimeType }) => [mimeType, createHash("sha256").update(bytes).digest("hex")]),
  };
  const fingerprintFields = input.documentId
    ? ["document_update", input.documentId, operationData]
    : ["document_create", input.projectId, operationData];
  const operation = input.operationId && {
    id: input.operationId,
    fingerprint: createHash("sha256").update(JSON.stringify(fingerprintFields)).digest("hex"),
  };
  if (operation && (!z.uuid().safeParse(operation.id).success
    || (!input.documentId && data.expectedVersion !== undefined))) {
    throw new DocumentError("发布请求 ID 无效", 400, "INVALID_OPERATION_ID");
  }
  if (isDemoMode) {
    if (uploadedImages) throw new DocumentError("当前模式不支持批量上传文档图片", 409, "MCP_UNAVAILABLE");
    return saveDemoDocument(actor, input, data);
  }
  return withDocumentProject(actor, input, true, async (client, user, project, canManage) => {
    if (operation) {
      const recorded = await getRecordedPublication<{ version: number; documentId?: string }>(client, user.id, operation).catch((error) => {
        if (error instanceof PublicationError) throw new DocumentError(error.message, error.status, error.code);
        throw error;
      });
      if (recorded) {
        // Earlier document updates recorded only the version number.
        const recordedId = recorded.documentId ?? input.documentId;
        if (!recordedId) throw documentUnavailable();
        const doc = await requireDocument(client, project.id, user.id, recordedId);
        const row = await loadVersion(client, doc.id, recorded.version);
        return getDetail(client, project.id, user, doc, row, canManage);
      }
    }
    const nameKey = data.format === "link" ? `link:${randomUUID()}` : documentNameKey(data.name ?? "");
    let doc = input.documentId || data.format !== "link"
      ? await findDocument(client, project.id, user.id, input.documentId ? { id: input.documentId } : { nameKey })
      : undefined;
    if (!doc && (input.documentId || data.expectedVersion !== undefined)) throw documentUnavailable();

    if (doc) requireExpectedDocumentVersion(data.expectedVersion, doc.currentVersion, doc.id, !input.documentId);
    const previous = doc && await loadVersion(client, doc.id, doc.currentVersion);
    if (previous && uploadedImages && previous.format !== "image") {
      throw new DocumentError("此文档的格式与请求不一致", 409, "DOCUMENT_FORMAT_MISMATCH");
    }
    const fields = uploadedImages ? {
      ...data,
      imageIds: await Promise.all(uploadedImages.map((image) => storeDocumentImage(project.id, image, client))),
    } : data;
    const content = applyDocumentFields(fields, previous);
    let row = previous;
    if (!previous || !sameDocumentContent(previous, content)) {
      const version = nextDocumentVersion(doc?.lastVersion ?? 0);
      const existingDocument = doc;
      if (!doc) {
        const { rows: [created] } = await client.query<{ id: string }>(
          "insert into project_documents (project_id, created_by, name_key) values ($1, $2, $3) returning id",
          [project.id, user.id, nameKey],
        );
        doc = { id: created.id, createdBy: user.id, currentVersion: version, lastVersion: version, following: false };
      }
      const { rows: [saved] } = await client.query<VersionRow>(
        `insert into project_document_versions as v
           (document_id, version, name, kind, tags, markdown, edited_by, edited_by_name, format, external_url, description, html, image_id, image_ids)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         returning ${versionColumns}, ${contentColumns}`,
        [doc.id, version, content.name, content.kind, content.tags, content.markdown, user.id, user.name,
          content.format, content.externalUrl, content.description, content.html, content.imageId, content.imageIds],
      );
      await client.query("update project_documents set current_version = $2, last_version = $2 where id = $1", [doc.id, version]);
      await attachDocumentImages(client, project.id, doc.id, version, documentContentImageIds(content, project.id),
        data.legacyImage ? documentImageMimeType(content.name) : undefined);
      doc = { ...doc, currentVersion: version, lastVersion: version };
      row = saved;
      if (existingDocument) {
        await enqueueDocumentNotification(client, {
          kind: "document_updated", projectId: project.id, documentId: doc.id, documentName: row.name,
          version, actorId: user.id, actorName: user.name,
        });
      }
    }
    if (!doc || !row) throw new Error("Document save did not return a version.");
    if (operation) await recordPublication(client, user.id, operation, { documentId: doc.id, version: row.version });
    return getDetail(client, project.id, user, doc, row, canManage);
  });
}

export async function deleteDocumentForActor(
  actor: UserProfile, projectId: string, documentId: string, version?: number,
): Promise<{ deleted: true } | { currentVersion: number }> {
  if (version !== undefined && !documentVersionSchema.safeParse(version).success) throw documentVersionUnavailable();
  if (isDemoMode) return deleteDemoDocument(actor, projectId, documentId, version);
  return withDocumentProject(actor, { projectId, documentId }, true, async (client, user, project, canManage) => {
    const doc = await requireDocument(client, project.id, user.id, documentId);
    requireDocumentDeletionPermission(canManage || doc.createdBy === user.id);
    const { rows: [row] } = await client.query<{ name: string }>(
      "select name from project_document_versions where document_id = $1 and version = $2",
      [doc.id, version ?? doc.currentVersion],
    );
    if (!row) throw documentVersionUnavailable();
    const retained = version !== undefined ? await loadVersions(client, doc.id) : [];
    if (version !== undefined) requireMultipleDocumentVersions(retained.length);
    await enqueueDocumentNotification(client, {
      kind: version === undefined ? "document_deleted" : "document_version_deleted",
      projectId: project.id, documentId: doc.id, documentName: row.name, version: version ?? doc.currentVersion,
      actorId: user.id, actorName: user.name,
    });
    await client.query(
      `insert into project_document_deletions (document_id, version, document_name, whole_document, deleted_by, deleted_by_name)
       select document_id, version, name, $2::integer is null, $3, $4
         from project_document_versions where document_id = $1 and ($2::integer is null or version = $2)`,
      [doc.id, version ?? null, user.id, user.name],
    );

    if (version === undefined) {
      await client.query("update project_documents set current_version = null, deleted_at = now() where id = $1", [doc.id]);
      await releaseDocumentImages(client, projectId, doc.id);
      await client.query("delete from project_document_follows where document_id = $1", [doc.id]);
      return { deleted: true };
    }
    const currentVersion = version === doc.currentVersion
      ? retained.find((entry) => entry.version !== version)!.version
      : doc.currentVersion;
    await client.query("update project_documents set current_version = $2 where id = $1", [doc.id, currentVersion]);
    await releaseDocumentImages(client, projectId, doc.id, version);
    return { currentVersion };
  });
}

export function followDocumentForActor(actor: UserProfile, projectId: string, documentId: string, following: boolean) {
  if (isDemoMode) return followDemoDocument(actor, projectId, documentId, following);
  return withDocumentProject(actor, { projectId, documentId }, true, async (client, user, project) => {
    const doc = await requireDocument(client, project.id, user.id, documentId);
    await client.query(
      following
        ? "insert into project_document_follows (document_id, user_id) values ($1, $2) on conflict do nothing"
        : "delete from project_document_follows where document_id = $1 and user_id = $2",
      [doc.id, user.id],
    );
    return { following };
  });
}
