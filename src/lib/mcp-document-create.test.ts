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

  it("将 HTML 和链接文档交给现有的版本化保存逻辑", async () => {
    const html = "<p>验收结果</p>";
    expect((await POST(upload({}, html, "验收.html"))).status).toBe(201);
    expect(saveDocumentForActor).toHaveBeenLastCalledWith(actor, {
      projectId, operationId, format: "html", html, kind: "other", name: "验收.html",
    });

    const form = new FormData();
    const input = { projectId, operationId, format: "link", name: "用例表", externalUrl: "https://example.test/cases", description: "回归用例" };
    for (const [key, value] of Object.entries(input)) form.set(key, value);
    expect((await POST(new Request("https://example.test", { method: "POST", body: form }))).status).toBe(201);
    expect(saveDocumentForActor).toHaveBeenLastCalledWith(actor, { ...input, kind: "other" });
  });

  it("一次传入有序图片及描述，遇到无效附件时不保存文档", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ projectId, operationId, name: "验收对比", description: "前后两张" })) form.set(key, value);
    const first = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
    const second = Uint8Array.from([255, 216, 255, 2]);
    form.append("images", new File([first], "before.png"));
    form.append("images", new File([second], "after.jpg"));
    const send = () => POST(new Request("https://example.test", { method: "POST", body: form }));
    expect((await send()).status).toBe(201);
    expect(saveDocumentForActor).toHaveBeenLastCalledWith(actor, {
      projectId, operationId, format: "image", name: "验收对比", description: "前后两张", kind: "other",
      uploadedImages: [{ mimeType: "image/png", bytes: Buffer.from(first) }, { mimeType: "image/jpeg", bytes: Buffer.from(second) }],
    });
    form.append("images", new File(["invalid"], "broken.png"));
    expect((await send()).status).toBe(400);
    expect(saveDocumentForActor).toHaveBeenCalledTimes(1);
  });
});
