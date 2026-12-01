import "server-only";

import { z } from "zod";
import { documentKinds, documentNameKey, maxDocumentBytes, type DocumentFormat } from "@/lib/project-document-types";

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
  format: z.enum(["markdown", "link"]).default("markdown"),
  externalUrl: z.string().optional(),
  expectedVersion: documentVersionSchema.optional(),
});

export type DocumentSaveInput = z.input<typeof saveSchema> & {
  projectId?: string;
  documentId?: string;
  operationId?: string;
};

function hasControlCharacter(value: string) {
  return [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

export function parseDocumentSave(input: unknown) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    throw new DocumentError("请检查文档类型、标签、正文和版本号", 400, "INVALID_DOCUMENT");
  }
  const { kind, format, expectedVersion } = parsed.data;
  const markdown = parsed.data.markdown ?? "";
  const name = parsed.data.name?.normalize("NFC").trim();
  const externalUrl = parsed.data.externalUrl?.trim() ?? "";
  if (format === "link") {
    if (!name || name.length > 160 || hasControlCharacter(name) || Buffer.from(name).toString("utf8") !== name) {
      throw new DocumentError("请填写有效的链接标题（最多 160 字符）", 400, "INVALID_DOCUMENT_NAME");
    }
    const url = URL.parse(externalUrl);
    if (externalUrl.length > 2048 || /\s/u.test(externalUrl) || !/^https?:\/\//i.test(externalUrl)
      || !url?.hostname || url.username || url.password) {
      throw new DocumentError("请输入完整的 HTTP 或 HTTPS 链接", 400, "INVALID_DOCUMENT_URL");
    }
    if (markdown) throw new DocumentError("链接文档只支持标题和链接", 400, "INVALID_DOCUMENT");
  } else if (parsed.data.markdown === undefined || parsed.data.externalUrl !== undefined) {
    throw new DocumentError("请提供 Markdown 正文", 400, "INVALID_DOCUMENT");
  }
  if (format === "markdown" && name !== undefined && (
    name.length > 160 || name.slice(0, -3).trim() === "" || !documentNameKey(name).endsWith(".md")
    || name.includes("/") || name.includes("\\") || hasControlCharacter(name)
    || Buffer.from(name).toString("utf8") !== name
  )) {
    throw new DocumentError("请输入有效的 .md 文件名（最多 160 字符）", 400, "INVALID_DOCUMENT_NAME");
  }
  const tags = parsed.data.tags && Array.from(new Set(parsed.data.tags.map((tag) => documentNameKey(tag)))).sort();
  if (tags?.some((tag) => !tag || tag.length > 32 || hasControlCharacter(tag)
    || Buffer.from(tag).toString("utf8") !== tag)) {
    throw new DocumentError("每个标签须为 1 至 32 个字符", 400, "INVALID_DOCUMENT_TAGS");
  }
  if (Buffer.byteLength(markdown, "utf8") > maxDocumentBytes) {
    throw new DocumentError("Markdown 文档不能超过 1 MiB", 413, "DOCUMENT_TOO_LARGE");
  }
  if (markdown.includes("\0") || Buffer.from(markdown).toString("utf8") !== markdown) {
    throw new DocumentError("Markdown 正文须为有效的 UTF-8 文本，且不能包含空字符", 400, "INVALID_DOCUMENT_ENCODING");
  }
  return { name, kind, tags, markdown, expectedVersion, format, externalUrl: format === "link" ? externalUrl : null };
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
type VersionContent = {
  name: string; kind: NonNullable<SaveFields["kind"]>; tags: string[];
  markdown: string; format: DocumentFormat; externalUrl: string | null;
};

export function applyDocumentFields(input: SaveFields, current?: VersionContent) {
  if (!current && !input.name) {
    throw new DocumentError("请填写 Markdown 文件名", 400, "INVALID_DOCUMENT_NAME");
  }
  if (current && input.format !== (current.format ?? "markdown")) {
    throw new DocumentError("此文档的格式与请求不一致", 409, "DOCUMENT_FORMAT_MISMATCH");
  }
  if (input.format === "markdown" && current && input.name && documentNameKey(input.name) !== documentNameKey(current.name)) {
    throw new DocumentError("请使用此文档的原文件名", 400, "INVALID_DOCUMENT_NAME");
  }
  return {
    name: input.format === "link" ? input.name! : (current?.name ?? input.name!),
    kind: input.kind ?? current?.kind ?? "other",
    tags: input.tags ?? current?.tags ?? [],
    markdown: input.markdown,
    format: input.format,
    externalUrl: input.externalUrl,
  } satisfies VersionContent;
}

export function sameDocumentContent(previous: VersionContent, next: VersionContent) {
  return previous.name === next.name && (previous.format ?? "markdown") === next.format
    && (previous.externalUrl ?? null) === next.externalUrl
    && previous.markdown === next.markdown && previous.kind === next.kind
    && previous.tags.length === next.tags.length && previous.tags.every((tag, index) => tag === next.tags[index]);
}

export function nextDocumentVersion(lastVersion: number) {
  if (!documentVersionSchema.safeParse(lastVersion + 1).success) {
    throw new DocumentError("此文档已达到版本数上限", 409, "DOCUMENT_VERSION_LIMIT");
  }
  return lastVersion + 1;
}
