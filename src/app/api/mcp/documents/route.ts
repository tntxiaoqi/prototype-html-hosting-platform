import { z } from "zod";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpDocumentFailure, mcpDocumentResult, readMcpDocumentUpload } from "@/lib/mcp-document-api";
import { mcpDocumentFilters, mcpPage, mcpSearchParams } from "@/lib/mcp-query";
import { documentKinds } from "@/lib/project-document-types";
import { listDocumentsForActor, saveDocumentForActor } from "@/lib/project-documents";

export const maxDuration = 60;

export async function GET(request: Request) {
  const access = await authenticateMcp(request);
  if (access.response) return access.response;
  const filters = z.object({ projectId: z.uuid(), ...mcpDocumentFilters }).safeParse(mcpSearchParams(request));
  if (!filters.success) return mcpJson({ message: "请检查原型 ID、文档查询条件和分页参数", code: "INVALID_FILTERS" }, 400);
  const { projectId, query: search, kind, format, offset = 0, limit = 20 } = filters.data;
  try {
    const list = await listDocumentsForActor(access.actor, projectId.toLowerCase());
    const name = search?.toLowerCase();
    const matches = list.documents.filter((item) => (!name || item.name.toLowerCase().includes(name))
      && (!kind || item.kind === kind) && (!format || item.format === format));
    const items = matches.slice(offset, offset + limit + 1).map(({ id, name, kind, format, tags, version }) => ({
      documentId: id, name, kind, format, tags, version,
    }));
    return mcpJson({ projectId: projectId.toLowerCase(), projectName: list.projectName, ...mcpPage(items, offset, limit) });
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}

const createSchema = z.object({
  projectId: z.uuid("原型 ID 无效"),
  kind: z.enum(documentKinds, "文档类型无效").default("other"),
});

export async function POST(request: Request) {
  const access = await authenticateMcp(request);
  if (access.response) return access.response;
  try {
    const { form, input: upload } = await readMcpDocumentUpload(request);
    const input = createSchema.safeParse({ projectId: form.get("projectId"), kind: form.get("kind") ?? undefined });
    if (!input.success) {
      return mcpJson({ message: input.error.issues[0].message, code: "INVALID_DOCUMENT" }, 400);
    }
    const document = await saveDocumentForActor(access.actor, {
      ...upload, projectId: input.data.projectId.toLowerCase(), kind: input.data.kind,
    });
    return mcpJson(mcpDocumentResult(document), 201);
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}
