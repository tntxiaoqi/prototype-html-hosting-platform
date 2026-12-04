import { z } from "zod";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpDocumentDetail, mcpDocumentFailure, mcpDocumentResult, readMcpDocumentUpload } from "@/lib/mcp-document-api";
import { parseDocumentVersion } from "@/lib/project-document-api";
import { getDocumentForActor, saveDocumentForActor } from "@/lib/project-documents";

export const maxDuration = 60;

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
    const version = new URL(request.url).searchParams.get("version");
    const document = await getDocumentForActor(access.actor, access.documentId, undefined,
      version === null ? undefined : parseDocumentVersion(version));
    return mcpJson(mcpDocumentDetail(document));
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}

export async function POST(request: Request, context: Context) {
  const access = await authorize(request, context);
  if (access.response) return access.response;
  try {
    const { form, input } = await readMcpDocumentUpload(request, true);
    const expected = form.get("expectedVersion");
    if (typeof expected !== "string" || !/^[1-9]\d{0,9}$/.test(expected) || Number(expected) > 2_147_483_647) {
      return mcpJson({ message: "请提供有效的预期版本号", code: "INVALID_DOCUMENT_OPERATION" }, 400);
    }
    const document = await saveDocumentForActor(access.actor, {
      ...input, documentId: access.documentId,
      expectedVersion: Number(expected),
    });
    return mcpJson(mcpDocumentResult(document));
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}
