import "server-only";

import { z } from "zod";
import { urlUnderBase } from "@/lib/app-path";
import { env } from "@/lib/env";
import { mcpJson } from "@/lib/mcp-access-token";
import { readDocumentImageFile, documentContentImageIds } from "@/lib/project-document-images";
import { DocumentError, type DocumentSaveInput } from "@/lib/project-document-input";
import {
  documentFileFormat, documentFormats, documentImageMimeType, maxDocumentBytes, maxMcpDocumentImageBytes,
  maxMcpDocumentImages, type DocumentDetail,
} from "@/lib/project-document-types";
import { readUploadForm } from "@/lib/upload-form";

export async function readMcpDocumentUpload(request: Request, updating = false) {
  const tooLarge = () => new DocumentError("文档图片总大小不能超过 50 MiB", 413, "DOCUMENT_TOO_LARGE");
  const invalid = () => new DocumentError("请选择 UTF-8 Markdown、HTML、图片，或提供链接信息", 400, "INVALID_DOCUMENT_UPLOAD");
  const form = await readUploadForm(request, maxMcpDocumentImageBytes + 32 * 1024, tooLarge, invalid);
  const operation = z.uuid().safeParse(form.get("operationId"));
  if (!operation.success) throw new DocumentError("发布请求 ID 无效", 400, "INVALID_DOCUMENT_OPERATION");
  const fields = z.object({
    format: z.enum(documentFormats).optional(),
    name: z.string().optional(),
    externalUrl: z.string().optional(),
    description: z.string().optional(),
  }).safeParse({
    format: form.get("format") ?? undefined,
    name: form.get("name") ?? undefined,
    externalUrl: form.get("externalUrl") ?? undefined,
    description: form.get("description") ?? undefined,
  });
  if (!fields.success) throw invalid();
  const { name, externalUrl, description } = fields.data;
  const file = form.get("file");
  const images = form.getAll("images");
  if (form.getAll("file").length > 1 || (file !== null && !(file instanceof File)) || (file && images.length)) throw invalid();
  const format = fields.data.format ?? (images.length ? "image" : file ? documentFileFormat(file.name) : undefined);
  const operationId = operation.data.toLowerCase();
  let input: DocumentSaveInput;

  if (format === "link") {
    if (file || images.length || !name || !externalUrl) throw invalid();
    input = { format, name, externalUrl, ...(description === undefined ? {} : { description }) };
  } else if (format === "image") {
    if (externalUrl !== undefined || images.length > maxMcpDocumentImages) throw invalid();
    const attachments = file ? [file] : images;
    if (!attachments.length || !attachments.every((entry): entry is File => entry instanceof File && Boolean(documentImageMimeType(entry.name)))) {
      throw invalid();
    }
    if (attachments.reduce((sum, attachment) => sum + attachment.size, 0) > maxMcpDocumentImageBytes) throw tooLarge();
    const uploadedImages = [];
    for (const attachment of attachments) {
      const image = await readDocumentImageFile(attachment);
      if (image.mimeType !== documentImageMimeType(attachment.name)) throw invalid();
      uploadedImages.push(image);
    }
    input = {
      format, uploadedImages,
      ...(updating ? {} : { name: name ?? attachments[0].name }),
      ...(description === undefined ? {} : { description }),
    };
  } else {
    if (!file || images.length || !format || documentFileFormat(file.name) !== format
      || externalUrl !== undefined || description !== undefined || name !== undefined) throw invalid();
    const content = await readTextFile(file, invalid);
    const fileName = updating ? {} : { name: file.name };
    input = format === "html" ? { ...fileName, format, html: content } : { ...fileName, markdown: content };
  }
  return { form, input: { ...input, operationId } };
}

async function readTextFile(file: File, invalid: () => DocumentError) {
  if (file.size > maxDocumentBytes) {
    throw new DocumentError("文本文档不能超过 1 MiB", 413, "DOCUMENT_TOO_LARGE");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  } catch {
    throw invalid();
  }
}

export function mcpDocumentResult(document: DocumentDetail) {
  const { id, projectId, name, kind, tags, version } = document;
  const documentUrl = urlUnderBase(env.manageUrl, `/projects/${projectId}/documents?document=${id}`);
  return { documentId: id, projectId, name, kind, tags, version, currentVersion: document.currentVersion, format: document.format, documentUrl };
}

export function mcpDocumentDetail(document: DocumentDetail) {
  const { format, markdown, html, externalUrl, description, versions } = document;
  const attachments = documentContentImageIds(document, document.projectId).map((imageId) => ({ imageId }));
  return {
    ...mcpDocumentResult(document), description, versions, attachments,
    ...(format === "markdown" && { markdown }),
    ...(format === "html" && { html }),
    ...(format === "link" && { externalUrl }),
  };
}

export function mcpDocumentFailure(error: unknown) {
  if (error instanceof DocumentError) {
    const { message, code, currentVersion, documentId } = error;
    return mcpJson({ message, code, currentVersion, documentId }, error.status);
  }
  console.error("MCP 文档操作失败", error instanceof Error ? error.name : "UnknownError");
  return mcpJson({ message: "文档操作失败，请稍后重试", code: "DOCUMENT_REQUEST_FAILED" }, 500);
}
