import "server-only";

import { z } from "zod";
import { readUploadForm } from "@/lib/upload-form";
import { mcpJson } from "@/lib/mcp-access-token";
import { publicationOperation, PublicationError } from "@/lib/mcp-publication";
import { readPrototypeUpload } from "@/lib/prototype-upload";

const maxFileSize = 50 * 1024 * 1024;
const maxRequestSize = 52 * 1024 * 1024;
const tooLarge = () => new PublicationError("MCP 上传文件或解压后的内容不能超过 50 MiB", 413, "UPLOAD_TOO_LARGE");

export async function readMcpPublication(request: Request, projectId?: string) {
  const input = await readUploadForm(request, maxRequestSize, tooLarge,
    () => new PublicationError("上传内容解析失败，请检查文件后重试", 400, "INVALID_UPLOAD"));
  const file = input.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new PublicationError("请选择 HTML、ZIP 或 RAR 文件", 400, "INVALID_UPLOAD");
  }
  if (file.size > maxFileSize) throw tooLarge();
  const operationId = z.uuid().safeParse(input.get("operationId"));
  if (!operationId.success) throw new PublicationError("发布请求 ID 无效", 400, "INVALID_OPERATION");
  const expected = input.get("expectedVersion");
  const expectedVersion = projectId ? Number(expected) : undefined;
  if (projectId && (typeof expected !== "string" || !/^[1-9]\d{0,9}$/.test(expected) || Number(expected) > 2_147_483_647)) {
    throw new PublicationError("请提供有效的预期版本号", 400, "INVALID_VERSION");
  }
  const form = new FormData();
  form.set("file", file);
  const name = input.get("name");
  if (!projectId && typeof name === "string" && name.trim()) form.set("name", name.trim().slice(0, 80));
  const operation = await publicationOperation(operationId.data.toLowerCase(), file, [projectId ?? null, expectedVersion ?? null, form.get("name")]);
  const upload = await readPrototypeUpload(form, maxFileSize, tooLarge);
  return { form, upload, operation, expectedVersion };
}

export function mcpPublicationFailure(error: unknown) {
  if (error instanceof PublicationError) {
    return mcpJson({ message: error.message, code: error.code, currentVersion: error.currentVersion }, error.status);
  }
  const message = error instanceof Error ? error.message : "";
  if (/^(?:个人存储|平台存储)/.test(message)) return mcpJson({ message, code: "QUOTA_EXCEEDED" }, 413);
  if (/^(?:请选择|仅支持|ZIP |RAR |项目|暂不支持|(?:index|preview)\.html)/.test(message)) {
    return mcpJson({ message, code: "INVALID_UPLOAD" }, 400);
  }
  console.error("MCP 原型发布失败", error instanceof Error ? error.name : "UnknownError");
  return mcpJson({ message: "原型发布失败，请稍后重试", code: "PUBLISH_FAILED" }, 500);
}
