import "server-only";

import { randomUUID } from "node:crypto";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { PoolClient } from "pg";
import { query } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { DocumentError } from "@/lib/project-document-input";
import { documentImageReference } from "@/lib/project-document-image-path";
import { maxDocumentImageBytes, orderedDocumentImages, type DocumentContent } from "@/lib/project-document-types";
import { readUploadForm } from "@/lib/upload-form";

export type DocumentImage = { mimeType: string; bytes: Buffer };
type DemoImage = DocumentImage & { projectId: string; createdAt: number; references: number };
const demoImageTtl = 24 * 60 * 60 * 1000;
const demoImages = new WeakMap<object, Map<string, DemoImage>>();

function demoImageStore() {
  let images = demoImages.get(demoStore.htmlFiles);
  if (!images) {
    images = new Map();
    demoImages.set(demoStore.htmlFiles, images);
  }
  for (const [id, image] of images) {
    if (!image.references && Date.now() - image.createdAt >= demoImageTtl) images.delete(id);
  }
  return images;
}

export function imageUnavailable() {
  return new DocumentError("图片不存在、已过期或不属于当前原型", 404, "DOCUMENT_IMAGE_NOT_FOUND");
}

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "image/png";
  if (bytes.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (/^GIF8[79]a$/.test(bytes.toString("latin1", 0, 6))) return "image/gif";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
}

export async function readDocumentImageUpload(request: Request): Promise<DocumentImage> {
  const invalid = () => new DocumentError("请选择 PNG、JPEG、WebP 或 GIF 图片", 400, "INVALID_DOCUMENT_IMAGE");
  const tooLarge = () => new DocumentError("图片最大为 5 MiB", 413, "DOCUMENT_IMAGE_TOO_LARGE");
  const form = await readUploadForm(request, maxDocumentImageBytes + 16 * 1024, tooLarge, invalid);
  return readDocumentImageFile(form.get("file"));
}

export async function readDocumentImageFile(file: FormDataEntryValue | null): Promise<DocumentImage> {
  const invalid = () => new DocumentError("请选择 PNG、JPEG、WebP 或 GIF 图片", 400, "INVALID_DOCUMENT_IMAGE");
  if (!(file instanceof File)) throw invalid();
  if (file.size > maxDocumentImageBytes) {
    throw new DocumentError("图片最大为 5 MiB", 413, "DOCUMENT_IMAGE_TOO_LARGE");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeType = imageType(bytes);
  if (!mimeType) throw invalid();
  return { bytes, mimeType };
}

export function referencedDocumentImages(markdown: string, projectId: string) {
  const definitions = new Map<string, string>();
  const identifiers = new Set<string>();
  const urls: string[] = [];
  const nodes: import("mdast").Nodes[] = [fromMarkdown(markdown)];
  while (nodes.length) {
    const node = nodes.pop()!;
    if ("children" in node) {
      for (let index = node.children.length - 1; index >= 0; index--) nodes.push(node.children[index]);
    }
    if (node.type === "image") urls.push(node.url);
    if (node.type === "imageReference") identifiers.add(node.identifier);
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
  }
  for (const identifier of identifiers) {
    const url = definitions.get(identifier);
    if (url) urls.push(url);
  }
  const ids = new Set<string>();
  for (const url of urls) {
    const reference = documentImageReference(url);
    if (!reference) continue;
    if (reference.projectId !== projectId) throw imageUnavailable();
    ids.add(reference.imageId);
  }
  return [...ids];
}

export async function storeDocumentImage(projectId: string, image: DocumentImage, client?: PoolClient) {
  const id = randomUUID();
  if (client) {
    await client.query("insert into project_document_images (id, project_id, mime_type, bytes) values ($1, $2, $3, $4)",
      [id, projectId, image.mimeType, image.bytes]);
  } else {
    demoImageStore().set(id, { ...image, projectId, createdAt: Date.now(), references: 0 });
  }
  return id;
}

export async function loadDocumentImage(projectId: string, id: string, client?: PoolClient) {
  const image = client
    ? (await client.query<DocumentImage>(
      'select mime_type as "mimeType", bytes from project_document_images where project_id = $1 and id = $2',
      [projectId, id],
    )).rows[0]
    : getDemoImage(projectId, id);
  if (!image) throw imageUnavailable();
  return image;
}

function getDemoImage(projectId: string, id: string) {
  const image = demoImageStore().get(id);
  if (!image || image.projectId !== projectId) throw imageUnavailable();
  return image;
}

export function documentContentImageIds(content: DocumentContent, projectId: string) {
  if (content.format === "image") return orderedDocumentImages(content);
  return content.format === "markdown" ? referencedDocumentImages(content.markdown, projectId) : [];
}

export function attachDemoDocumentImages(projectId: string, ids: string[], mimeType?: string) {
  const images = ids.map((id) => getDemoImage(projectId, id));
  if (mimeType && images.some((image) => image.mimeType !== mimeType)) throw imageFormatMismatch();
  for (const image of images) image.references++;
}

export function releaseDemoDocumentImages(projectId: string, ids: string[]) {
  for (const id of ids) {
    const image = getDemoImage(projectId, id);
    if (--image.references === 0) demoImageStore().delete(id);
  }
}

function imageFormatMismatch() {
  return new DocumentError("图片内容与文件扩展名不匹配", 400, "INVALID_DOCUMENT_IMAGE");
}

export async function attachDocumentImages(client: PoolClient, projectId: string, documentId: string, version: number, ids: string[], mimeType?: string) {
  if (!ids.length) return;
  const result = await client.query(
    "update project_document_images set attached = true where project_id = $1 and id = any($2::uuid[]) returning mime_type",
    [projectId, ids],
  );
  if (result.rowCount !== ids.length) throw imageUnavailable();
  if (mimeType && result.rows.some((row) => row.mime_type !== mimeType)) throw imageFormatMismatch();
  await client.query(
    "insert into project_document_version_images (document_id, version, image_id) select $1, $2, unnest($3::uuid[])",
    [documentId, version, ids],
  );
}

export async function releaseDocumentImages(client: PoolClient, projectId: string, documentId: string, version?: number) {
  const { rows } = await client.query<{ image_id: string }>(
    "select distinct image_id from project_document_version_images where document_id = $1 and ($2::integer is null or version = $2)",
    [documentId, version ?? null],
  );
  await client.query(
    "delete from project_document_versions where document_id = $1 and ($2::integer is null or version = $2)",
    [documentId, version ?? null],
  );
  if (!rows.length) return;
  await client.query(
    "delete from project_document_images i where i.project_id = $1 and i.id = any($2::uuid[]) and not exists " +
    "(select 1 from project_document_version_images r where r.image_id = i.id)",
    [projectId, rows.map(({ image_id }) => image_id)],
  );
}

async function cleanExpiredDocumentImages() {
  try {
    await query(`with expired as (
      select id from project_document_images where not attached and created_at <= now() - interval '24 hours'
      order by created_at for update skip locked limit 500
    )
    delete from project_document_images using expired where project_document_images.id = expired.id`);
  } catch (error) {
    console.error("清理过期文档图片失败", error instanceof Error ? error.name : "UnknownError");
  }
}

declare global {
  var __documentImageCleanupStarted: boolean | undefined;
}

export function startDocumentImageCleanup() {
  if (globalThis.__documentImageCleanupStarted) return;
  globalThis.__documentImageCleanupStarted = true;
  void cleanExpiredDocumentImages();
  setInterval(() => void cleanExpiredDocumentImages(), 15 * 60 * 1000).unref();
}
