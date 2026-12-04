import { z } from "zod";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpDocumentFailure, mcpDocumentResult, readMcpDocumentUpload } from "@/lib/mcp-document-api";
import { DocumentError, getDocumentForActor, saveDocumentForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string }> };

async function authorize(request: Request, context: Context) {
  const auth = await authenticateMcp(request);
  if (auth.response) return { response: auth.response };
  const id = z.uuid().safeParse((await context.params).id);
  if (!id.success) return { response: mcpJson({ message: "文档不存在或无权访问", code: "DOCUMENT_NOT_FOUND" }, 404) };
  return { actor: auth.actor, documentId: id.data.toLowerCase() };
}

export async function GET(request: Request, context: Context) {
  const access = await authorize(request, context);
  if (access.response) return access.response;
  try {
    const document = await getDocumentForActor(access.actor, access.documentId);
    if (document.format !== "markdown") {
      throw new DocumentError("MCP 文档工具仅支持 Markdown，请在平台打开此文档", 409, "DOCUMENT_FORMAT_MISMATCH");
    }
    return mcpJson({ ...mcpDocumentResult(document), markdown: document.markdown });
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}

export async function POST(request: Request, context: Context) {
  const access = await authorize(request, context);
  if (access.response) return access.response;
  try {
    const { form, markdown, operationId } = await readMcpDocumentUpload(request);
    const expected = form.get("expectedVersion");
    if (typeof expected !== "string" || !/^[1-9]\d{0,9}$/.test(expected) || Number(expected) > 2_147_483_647) {
      return mcpJson({ message: "请提供有效的预期版本号", code: "INVALID_DOCUMENT_OPERATION" }, 400);
    }
    const document = await saveDocumentForActor(access.actor, {
      documentId: access.documentId,
      markdown,
      expectedVersion: Number(expected),
      operationId,
    });
    return mcpJson(mcpDocumentResult(document));
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}
