import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { maxDocumentBytes } from "@/lib/project-document-types";
import { DocumentError, type DocumentSaveInput } from "@/lib/project-document-input";
import { rejectInvalidOrigin } from "@/lib/security";
import type { UserProfile } from "@/lib/types";

const maxJsonBytes = 6 * maxDocumentBytes + 8_192;

function json(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "private, no-store" } });
}

export async function withDocumentRequest(request: Request, work: (actor: UserProfile) => Promise<unknown>) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const error = rejectInvalidOrigin(request);
    if (error) {
      error.headers.set("cache-control", "private, no-store");
      return error;
    }
  }
  try {
    const actor = await getCurrentUser();
    if (!actor) throw new DocumentError("请先登录", 401, "UNAUTHORIZED");
    const result = await work(actor);
    return result instanceof Response ? result : json(result);
  } catch (error) {
    if (error instanceof DocumentError) {
      return json({
        message: error.message,
        code: error.code,
        currentVersion: error.currentVersion,
        documentId: error.documentId,
      }, error.status);
    }
    console.error("原型文档请求失败", error instanceof Error ? error.name : "UnknownError");
    return json({ message: "无法处理文档请求，请稍后再试", code: "DOCUMENT_REQUEST_FAILED" }, 500);
  }
}

export async function readDocumentRequest(request: Request): Promise<Omit<DocumentSaveInput, "projectId" | "documentId" | "operationId">> {
  const reader = request.body?.getReader();
  const invalid = new DocumentError("请求正文必须为 UTF-8 JSON 对象", 400, "INVALID_DOCUMENT");
  const tooLarge = new DocumentError("文本文档不能超过 1 MiB", 413, "DOCUMENT_TOO_LARGE");
  if (!reader) throw invalid;
  if (Number(request.headers.get("content-length")) > maxJsonBytes) {
    void reader.cancel().catch(() => undefined);
    throw tooLarge;
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const parts: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxJsonBytes) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge;
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    const input = JSON.parse(parts.join(""));
    if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid;
    const { name, kind, tags, markdown, expectedVersion, format, externalUrl, description, html, imageId, imageIds } = input;
    return { name, kind, tags, markdown, expectedVersion, format, externalUrl, description, html, imageId, imageIds };
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    void reader.cancel().catch(() => undefined);
    throw invalid;
  } finally {
    reader.releaseLock();
  }
}

export function parseDocumentVersion(value: string) {
  const version = Number(value);
  if (!/^[1-9]\d{0,9}$/.test(value) || version > 2_147_483_647) {
    throw new DocumentError("文档版本不存在", 404, "DOCUMENT_VERSION_NOT_FOUND");
  }
  return version;
}
