import { z } from "zod";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpDocumentFailure, mcpDocumentResult, readMcpDocumentUpload } from "@/lib/mcp-document-api";
import { documentKinds } from "@/lib/project-document-types";
import { saveDocumentForActor } from "@/lib/project-documents";

const createSchema = z.object({
  projectId: z.uuid("原型 ID 无效"),
  kind: z.enum(documentKinds, "文档类型无效").default("other"),
});

export async function POST(request: Request) {
  const access = await authenticateMcp(request);
  if (access.response) return access.response;
  try {
    const { form, name, markdown, operationId } = await readMcpDocumentUpload(request);
    const input = createSchema.safeParse({ projectId: form.get("projectId"), kind: form.get("kind") ?? undefined });
    if (!input.success) {
      return mcpJson({ message: input.error.issues[0].message, code: "INVALID_DOCUMENT" }, 400);
    }
    const document = await saveDocumentForActor(access.actor, {
      projectId: input.data.projectId.toLowerCase(), kind: input.data.kind, name, markdown, operationId,
    });
    return mcpJson(mcpDocumentResult(document), 201);
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}
