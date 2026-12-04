import "server-only";

import { z } from "zod";
import type { DocumentImage } from "@/lib/project-document-images";
import {
  documentFileFormat, documentFormats, documentKinds, documentNameKey, maxDocumentBytes,
  maxDocumentDescriptionLength, orderedDocumentImages, type DocumentContent,
} from "@/lib/project-document-types";

export class DocumentError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly currentVersion?: number,
    readonly documentId?: string,
  ) {
    super(message);
  }
}

export const documentVersionSchema = z.number().int().min(1).max(2_147_483_647);

const saveSchema = z.object({
  name: z.string().max(240).optional(),
  kind: z.enum(documentKinds).optional(),
  tags: z.array(z.string().max(64)).max(20).optional(),
  markdown: z.string().optional(),
  format: z.enum(documentFormats).default("markdown"),
  externalUrl: z.string().optional(),
  description: z.string().optional(),
  html: z.string().optional(),
  imageId: z.uuid().optional(),
  imageIds: z.array(z.uuid()).min(1).optional(),
  expectedVersion: documentVersionSchema.optional(),
});

export type DocumentSaveInput = z.input<typeof saveSchema> & {
  projectId?: string;
  documentId?: string;
  operationId?: string;
  uploadedImages?: DocumentImage[];
};

function hasControlCharacter(value: string) {
  return [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

function validUtf8(value: string) {
  return !value.includes("\0") && Buffer.from(value).toString("utf8") === value;
}

export function parseDocumentSave(input: unknown) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    throw new DocumentError("请检查文档类型、标签、正文和版本号", 400, "INVALID_DOCUMENT");
  }
  const { kind, format, expectedVersion, html, imageId, imageIds } = parsed.data;
  const markdown = parsed.data.markdown ?? "";
  const name = parsed.data.name?.normalize("NFC").trim();
  const externalUrl = parsed.data.externalUrl?.trim() ?? "";
  const description = parsed.data.description?.trim();
  if ((format !== "link" && parsed.data.externalUrl !== undefined)
    || (format !== "link" && format !== "image" && description !== undefined)
    || (format === "html") !== (html !== undefined)
    || (format !== "image" && (imageId !== undefined || imageIds !== undefined))
    || (format !== "markdown" && markdown)) {
    throw new DocumentError("文档格式与正文不一致", 400, "INVALID_DOCUMENT");
  }
  if (format === "link") {
    if (!name || name.length > 160 || hasControlCharacter(name) || Buffer.from(name).toString("utf8") !== name) {
      throw new DocumentError("请填写有效的链接标题（最多 160 字符）", 400, "INVALID_DOCUMENT_NAME");
    }
    const url = URL.parse(externalUrl);
    if (externalUrl.length > 2048 || /\s/u.test(externalUrl) || !/^https?:\/\//i.test(externalUrl)
      || !url?.hostname || url.username || url.password) {
      throw new DocumentError("请输入完整的 HTTP 或 HTTPS 链接", 400, "INVALID_DOCUMENT_URL");
    }
  } else if (format === "markdown" && parsed.data.markdown === undefined) {
    throw new DocumentError("请提供 Markdown 正文", 400, "INVALID_DOCUMENT");
  }
  if (description !== undefined && (description.length > maxDocumentDescriptionLength || !validUtf8(description))) {
    throw new DocumentError("请输入有效的文档描述（最多 500 字）", 400, "INVALID_DOCUMENT_DESCRIPTION");
  }
  const legacyImage = imageId !== undefined && imageIds === undefined;
  const images = imageIds?.map((id) => id.toLowerCase()) ?? (legacyImage ? [imageId.toLowerCase()] : undefined);
  if (images && (new Set(images).size !== images.length || (imageId && images[0] !== imageId.toLowerCase()))) {
    throw new DocumentError("文档图片不能重复，且首张图片必须一致", 400, "INVALID_DOCUMENT_IMAGE");
  }
  if (format !== "link" && name !== undefined && (
    !name || name.length > 160
    || ((format !== "image" || legacyImage) && (!name.slice(0, name.lastIndexOf(".")).trim() || documentFileFormat(name) !== format))
    || name.includes("/") || name.includes("\\") || hasControlCharacter(name)
    || Buffer.from(name).toString("utf8") !== name
  )) {
    throw new DocumentError("请输入与文档格式匹配的文件名（最多 160 字符）", 400, "INVALID_DOCUMENT_NAME");
  }
  const tags = parsed.data.tags && Array.from(new Set(parsed.data.tags.map((tag) => documentNameKey(tag)))).sort();
  if (tags?.some((tag) => !tag || tag.length > 32 || hasControlCharacter(tag)
    || Buffer.from(tag).toString("utf8") !== tag)) {
    throw new DocumentError("每个标签须为 1 至 32 个字符", 400, "INVALID_DOCUMENT_TAGS");
  }
  const text = html ?? markdown;
  if (Buffer.byteLength(text, "utf8") > maxDocumentBytes) {
    throw new DocumentError("文本文档不能超过 1 MiB", 413, "DOCUMENT_TOO_LARGE");
  }
  if (!validUtf8(text)) {
    throw new DocumentError("正文须为有效的 UTF-8 文本，且不能包含空字符", 400, "INVALID_DOCUMENT_ENCODING");
  }
  return {
    name, kind, tags, markdown, expectedVersion, format, externalUrl: format === "link" ? externalUrl : null,
    description, html: html ?? null, imageIds: images, legacyImage,
  };
}

export function projectUnavailable() {
  return new DocumentError("原型不存在或无权查看", 404, "PROJECT_NOT_FOUND");
}

export function documentUnavailable() {
  return new DocumentError("文档不存在或无权查看", 404, "DOCUMENT_NOT_FOUND");
}

export function documentVersionUnavailable() {
  return new DocumentError("文档版本不存在", 404, "DOCUMENT_VERSION_NOT_FOUND");
}

export function requireExpectedDocumentVersion(
  expected: number | undefined,
  current: number,
  documentId: string,
  byName: boolean,
) {
  if (expected === current) return;
  if (expected === undefined && byName) {
    throw new DocumentError("该文档已存在，请确认并保存为新版本", 409, "DOCUMENT_EXISTS", current, documentId);
  }
  throw new DocumentError("文档已发布新版本，请查看当前版本后再保存", 409, "DOCUMENT_CONFLICT", current, documentId);
}

export function requireDocumentDeletionPermission(allowed: boolean) {
  if (!allowed) {
    throw new DocumentError("无权删除此文档", 403, "DOCUMENT_DELETE_FORBIDDEN");
  }
}

export function requireMultipleDocumentVersions(remaining: number) {
  if (remaining < 2) {
    throw new DocumentError("只剩一个版本，请使用删除文档", 409, "LAST_DOCUMENT_VERSION");
  }
}

type SaveFields = ReturnType<typeof parseDocumentSave>;
type VersionContent = DocumentContent & { kind: NonNullable<SaveFields["kind"]>; tags: string[] };

export function applyDocumentFields(input: SaveFields, current?: VersionContent) {
  if (!current && !input.name) {
    throw new DocumentError("请填写文档名称", 400, "INVALID_DOCUMENT_NAME");
  }
  if (current && input.format !== (current.format ?? "markdown")) {
    throw new DocumentError("此文档的格式与请求不一致", 409, "DOCUMENT_FORMAT_MISMATCH");
  }
  if (input.format !== "link" && current && input.name && documentNameKey(input.name) !== documentNameKey(current.name)) {
    throw new DocumentError("请使用此文档的原文件名", 400, "INVALID_DOCUMENT_NAME");
  }
  const imageIds = input.imageIds ?? (current ? orderedDocumentImages(current) : []);
  if (input.format === "image" && !imageIds.length) {
    throw new DocumentError("请至少添加一张文档图片", 400, "INVALID_DOCUMENT_IMAGE");
  }
  return {
    name: input.format === "link" ? input.name! : (current?.name ?? input.name!),
    kind: input.kind ?? current?.kind ?? "other",
    tags: input.tags ?? current?.tags ?? [],
    markdown: input.markdown,
    format: input.format,
    externalUrl: input.externalUrl,
    description: input.description ?? current?.description ?? "",
    html: input.html,
    imageId: imageIds[0] ?? null,
    imageIds,
  } satisfies VersionContent;
}

export function sameDocumentContent(previous: VersionContent, next: VersionContent) {
  const previousImages = orderedDocumentImages(previous);
  return previous.name === next.name && (previous.format ?? "markdown") === next.format
    && (previous.externalUrl ?? null) === next.externalUrl
    && (previous.description ?? "") === next.description
    && (previous.html ?? null) === next.html
    && previousImages.length === next.imageIds.length && previousImages.every((id, index) => id === next.imageIds[index])
    && previous.markdown === next.markdown && previous.kind === next.kind
    && previous.tags.length === next.tags.length && previous.tags.every((tag, index) => tag === next.tags[index]);
}

export function nextDocumentVersion(lastVersion: number) {
  if (!documentVersionSchema.safeParse(lastVersion + 1).success) {
    throw new DocumentError("此文档已达到版本数上限", 409, "DOCUMENT_VERSION_LIMIT");
  }
  return lastVersion + 1;
}
