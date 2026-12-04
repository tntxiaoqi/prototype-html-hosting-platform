import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/mcp/documents/route";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { DocumentError } from "@/lib/project-document-input";
import { saveDocumentForActor } from "@/lib/project-documents";

vi.mock("@/lib/mcp-access-token", async (load) => ({
  ...await load<typeof import("@/lib/mcp-access-token")>(), authenticateMcp: vi.fn(),
}));
vi.mock("@/lib/project-documents", () => ({ saveDocumentForActor: vi.fn() }));

const projectId = "45d21991-65e4-4564-99b8-7cd096c78df6";
const documentId = "6cacd154-79d2-4866-b75a-9a5110a99b7e";
const operationId = "69dbb4aa-00f9-46ac-85fb-5ac878147217";
const markdown = "\uFEFF# 新文档\r\n";
const actor = { id: "fixture" } as NonNullable<Awaited<ReturnType<typeof authenticateMcp>>["actor"]>;

function upload(fields: Record<string, string> = {}, content: BlobPart = markdown, name = "验收说明.md") {
  const form = new FormData();
  form.set("file", new File([content], name));
  for (const [key, value] of Object.entries({ projectId, operationId, ...fields })) form.set(key, value);
  return new Request("https://example.test/manage/api/mcp/documents", { method: "POST", body: form });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authenticateMcp).mockResolvedValue({ actor });
  vi.mocked(saveDocumentForActor).mockImplementation(async (_actor, input) => ({
    id: documentId, projectId, name: input.name!, kind: input.kind!, version: 1, currentVersion: 1,
    editedAt: "2026-11-30T00:00:00.000Z", editedBy: "Fixture", tags: [], markdown: input.markdown ?? "",
    canDelete: true, canShare: true, following: false, versions: [], format: "markdown", externalUrl: null,
    description: "", html: null, imageId: null, imageIds: [],
  }));
});

describe("MCP 新建文档", () => {
  it.each([[undefined, "other"], ["test", "test"]] as const)("接受文档类型 %s", async (kind, expected) => {
    const response = await POST(upload(kind ? { kind } : {}));
    expect(response.status).toBe(201);
    expect(saveDocumentForActor).toHaveBeenCalledWith(actor, { projectId, operationId, markdown, kind: expected, name: "验收说明.md" });
    expect(await response.json()).toMatchObject({ projectId, documentId, kind: expected, version: 1,
      documentUrl: expect.stringContaining(`/projects/${projectId}/documents?document=${documentId}`) });
  });

  it("在鉴权或上传校验失败时不保存文件", async () => {
    vi.mocked(authenticateMcp).mockResolvedValueOnce({ response: mcpJson({}, 401) });
    expect((await POST(upload())).status).toBe(401);
    expect((await POST(upload({ kind: "misc" }))).status).toBe(400);
    expect((await POST(upload({ projectId: "invalid" }))).status).toBe(400);
    expect((await POST(upload({}, Uint8Array.of(255)))).status).toBe(400);
    expect((await POST(upload({}, markdown, "prose.txt"))).status).toBe(400);
    expect(saveDocumentForActor).not.toHaveBeenCalled();
  });

  it("保留项目权限结果并提供同名文档的 ID 和版本", async () => {
    vi.mocked(saveDocumentForActor)
      .mockRejectedValueOnce(new DocumentError("无权访问", 404, "PROJECT_NOT_FOUND"))
      .mockRejectedValueOnce(new DocumentError("同名文档已存在", 409, "DOCUMENT_EXISTS", 2, documentId));
    expect((await POST(upload())).status).toBe(404);
    const response = await POST(upload());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ documentId, currentVersion: 2, code: "DOCUMENT_EXISTS" });
  });
});
