import "server-only";

import { z } from "zod";
import { urlUnderBase } from "@/lib/app-path";
import { env } from "@/lib/env";
import { mcpJson } from "@/lib/mcp-access-token";
import { DocumentError } from "@/lib/project-document-input";
import { maxDocumentBytes, type DocumentDetail } from "@/lib/project-document-types";
import { readUploadForm } from "@/lib/upload-form";

export async function readMcpDocumentUpload(request: Request) {
  const tooLarge = () => new DocumentError("Markdown 文件不能超过 1 MiB", 413, "DOCUMENT_TOO_LARGE");
  const invalid = () => new DocumentError("请选择 UTF-8 编码的 .md 文件", 400, "INVALID_DOCUMENT_UPLOAD");
  const form = await readUploadForm(request, maxDocumentBytes + 16 * 1024, tooLarge, invalid);
  const file = form.get("file");
  if (!(file instanceof File) || !/\.md$/i.test(file.name.trim())) throw invalid();
  if (file.size > maxDocumentBytes) throw tooLarge();
  const operation = z.uuid().safeParse(form.get("operationId"));
  if (!operation.success) throw new DocumentError("发布请求 ID 无效", 400, "INVALID_DOCUMENT_OPERATION");
  let markdown: string;
  try {
    markdown = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  } catch {
    throw invalid();
  }
  return { form, name: file.name, markdown, operationId: operation.data.toLowerCase() };
}

export function mcpDocumentResult(document: DocumentDetail) {
  const { id, projectId, name, kind, tags, version } = document;
  const documentUrl = urlUnderBase(env.manageUrl, `/projects/${projectId}/documents?document=${id}`);
  return { documentId: id, projectId, name, kind, tags, version, documentUrl };
}

export function mcpDocumentFailure(error: unknown) {
  if (error instanceof DocumentError) {
    const { message, code, currentVersion, documentId } = error;
    return mcpJson({ message, code, currentVersion, documentId }, error.status);
  }
  console.error("MCP 文档操作失败", error instanceof Error ? error.name : "UnknownError");
  return mcpJson({ message: "文档操作失败，请稍后重试", code: "DOCUMENT_REQUEST_FAILED" }, 500);
}
