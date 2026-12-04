import { beforeEach, describe, expect, it, vi } from "vitest";
import { demoStore, resetDemoStore } from "@/lib/demo-store";
import { maxDocumentBytes } from "@/lib/project-document-types";
import {
  deleteDocumentForActor, followDocumentForActor, getDocumentForActor, listDocumentsForActor, saveDocumentForActor, saveImageForActor,
} from "@/lib/project-documents";
import { getSharedDocumentImage, manageDocumentShare } from "@/lib/project-document-shares";

vi.mock("@/lib/env", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/env")>(),
  isDemoMode: true,
}));

function scenario() {
  const owner = demoStore.users.find(({ id }) => id === "user-admin")!;
  const collaborator = demoStore.users.find(({ id }) => id === "user-product")!;
  const outsider = demoStore.users.find(({ id }) => id === "user-data")!;
  const project = demoStore.projects.find(({ id }) => id === "project-1")!;
  project.collaborationDepartmentIds = [collaborator.departmentId];
  return { owner, collaborator, outsider, projectId: project.id };
}

beforeEach(resetDemoStore);

describe("prototype documents", () => {
  it("versions an ordered image collection and only shares the current collection", async () => {
    const { owner, projectId } = scenario();
    const imageA = await saveImageForActor(owner, projectId, { mimeType: "image/png", bytes: Buffer.from([1]) });
    const imageB = await saveImageForActor(owner, projectId, { mimeType: "image/jpeg", bytes: Buffer.from([2]) });
    const imageC = await saveImageForActor(owner, projectId, { mimeType: "image/gif", bytes: Buffer.from([3]) });
    const current = await saveDocumentForActor(owner, {
      projectId, format: "image", name: "走查截图", imageIds: [imageB, imageA], description: "V1 说明",
    });
    expect(current).toMatchObject({ imageId: imageB, imageIds: [imageB, imageA], description: "V1 说明", version: 1 });
    const share = await manageDocumentShare(owner, projectId, current.id, { enabled: true });
    const code = new URL(share.url!).pathname.split("/").filter(Boolean).at(-1)!;
    await expect(getSharedDocumentImage(code, imageA)).resolves.toMatchObject({ mimeType: "image/png" });
    await expect(getSharedDocumentImage(code, imageC)).resolves.toBeNull();
    const update = { projectId, documentId: current.id, format: "image" as const, expectedVersion: 1 };
    await expect(saveDocumentForActor(owner, { ...update, imageIds: [], description: "" })).rejects.toMatchObject({ status: 400 });
    await expect(saveDocumentForActor(owner, { ...update, imageIds: [imageB, imageC], description: "" }))
      .resolves.toMatchObject({ imageIds: [imageB, imageC], description: "", version: 2 });
    await expect(getDocumentForActor(owner, current.id, projectId, 1))
      .resolves.toMatchObject({ imageIds: [imageB, imageA], description: "V1 说明" });
    await expect(getSharedDocumentImage(code, imageA)).resolves.toBeNull();
    await expect(deleteDocumentForActor(owner, projectId, current.id, 2)).resolves.toEqual({ currentVersion: 1 });
    await expect(getSharedDocumentImage(code, imageA)).resolves.toMatchObject({ mimeType: "image/png" });
  });

  it("keeps legacy image input and permits a description-only edit", async () => {
    const { owner, projectId } = scenario();
    const imageId = await saveImageForActor(owner, projectId, { mimeType: "image/png", bytes: Buffer.from([1]) });
    const initial = await saveDocumentForActor(owner, { projectId, format: "image", name: "旧截图.png", imageId });
    expect(initial).toMatchObject({ imageId, imageIds: [imageId] });
    await expect(saveDocumentForActor(owner, {
      projectId, documentId: initial.id, expectedVersion: 1, format: "image", description: "补充描述",
    })).resolves.toMatchObject({ imageId, imageIds: [imageId], version: 2, description: "补充描述" });
  });
  it("saves an empty Markdown document and keeps same-title links independent and versioned", async () => {
    const { owner, projectId } = scenario();
    await expect(saveDocumentForActor(owner, { projectId, name: "空白.md", markdown: "" })).resolves.toMatchObject({
      format: "markdown", version: 1, kind: "other", markdown: "",
    });
    const input = { projectId, name: "项目链接", format: "link" as const, externalUrl: "https://example.com/one", description: "初版描述" };
    const first = await saveDocumentForActor(owner, input);
    const second = await saveDocumentForActor(owner, { ...input, externalUrl: "http://example.com/two" });
    expect(second.id).not.toBe(first.id);
    await expect(saveDocumentForActor(owner, {
      ...input, documentId: first.id, expectedVersion: 1, name: "新版链接", externalUrl: "https://example.com/three", description: "新版描述",
    })).resolves.toMatchObject({ format: "link", name: "新版链接", version: 2, externalUrl: "https://example.com/three", description: "新版描述" });
    await expect(getDocumentForActor(owner, first.id, projectId, 1)).resolves.toMatchObject({
      name: input.name, externalUrl: input.externalUrl, format: "link", description: "初版描述",
    });
    await expect(saveDocumentForActor(owner, {
      projectId, documentId: first.id, expectedVersion: 2, markdown: "# Markdown",
    })).rejects.toMatchObject({ code: "DOCUMENT_FORMAT_MISMATCH" });
    await expect(saveDocumentForActor(owner, {
      ...input, externalUrl: "javascript:alert(1)",
    })).rejects.toMatchObject({ code: "INVALID_DOCUMENT_URL" });
  });

  it("versions HTML uploads by filename and preserves the original source", async () => {
    const { owner, projectId } = scenario();
    const input = { projectId, name: "页面.HTM", format: "html" as const, html: "<h1>初版</h1>" };
    const first = await saveDocumentForActor(owner, input);
    expect(first).toMatchObject({ format: "html", version: 1, html: input.html });
    const replacement = { ...input, html: "<h1>新版</h1>" };
    await expect(saveDocumentForActor(owner, replacement)).rejects.toMatchObject({ code: "DOCUMENT_EXISTS" });
    await expect(saveDocumentForActor(owner, { ...replacement, expectedVersion: 1 })).resolves.toMatchObject({
      id: first.id, version: 2, html: replacement.html,
    });
    await expect(getDocumentForActor(owner, first.id, projectId, 1)).resolves.toMatchObject({ html: input.html });
  });

  it("keeps an identical UTF-8 document on its existing version and matches normalized filenames", async () => {
    const { owner, collaborator, projectId } = scenario();
    const markdown = "\ufeff# 标题\r\n\r\n保留尾随空格  \r\n";
    const first = await saveDocumentForActor(owner, {
      projectId, name: "Café.MD", kind: "product", tags: [" Beta ", "计划", "beta"], markdown,
    });
    const sameName = { projectId, name: "  CAFe\u0301.md ", markdown };
    await expect(saveDocumentForActor(collaborator, sameName)).rejects.toMatchObject({
      code: "DOCUMENT_EXISTS", currentVersion: 1, documentId: first.id,
    });
    await expect(saveDocumentForActor(collaborator, { ...sameName, expectedVersion: 1 })).resolves.toMatchObject({
      id: first.id, version: 1, name: first.name, kind: "product", tags: ["beta", "计划"], markdown, editedBy: owner.name,
    });
    await expect(listDocumentsForActor(collaborator, projectId)).resolves.toMatchObject({
      documents: [{ id: first.id, version: 1, canDelete: false }], tags: ["beta", "计划"],
    });
  });

  it("rejects concurrent stale saves and advances the version after a current-version deletion", async () => {
    const { owner, collaborator, projectId } = scenario();
    const first = await saveDocumentForActor(owner, { projectId, name: "交互.md", markdown: "# 第一版" });
    const target = { projectId, documentId: first.id, expectedVersion: 1 };
    const attempts = await Promise.allSettled([
      saveDocumentForActor(owner, { ...target, markdown: "# 第二版" }),
      saveDocumentForActor(collaborator, { ...target, markdown: "# 另一个草稿" }),
    ]);
    expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(attempts.find(({ status }) => status === "rejected")).toMatchObject({
      reason: { code: "DOCUMENT_CONFLICT", currentVersion: 2 },
    });
    await expect(getDocumentForActor(collaborator, first.id, projectId, 1)).resolves.toMatchObject({
      version: 1, currentVersion: 2, markdown: "# 第一版",
    });
    await expect(deleteDocumentForActor(collaborator, projectId, first.id, 2)).rejects.toMatchObject({ status: 403 });
    await expect(deleteDocumentForActor(owner, projectId, first.id, 2)).resolves.toEqual({ currentVersion: 1 });
    await expect(deleteDocumentForActor(owner, projectId, first.id, 1)).rejects.toMatchObject({ code: "LAST_DOCUMENT_VERSION" });
    await expect(saveDocumentForActor(collaborator, { ...target, markdown: "# 第三版" })).resolves.toMatchObject({
      id: first.id, version: 3, editedBy: collaborator.name, versions: [{ version: 3 }, { version: 1 }],
    });
  });

  it("allows collaborators to upload and edit while limiting following and deleting to the relevant permissions", async () => {
    const { owner, collaborator, outsider, projectId } = scenario();
    const first = await saveDocumentForActor(collaborator, { projectId, name: "规格.md", markdown: "起草" });
    await expect(getDocumentForActor(outsider, first.id)).rejects.toMatchObject({ status: 404 });
    await expect(followDocumentForActor(outsider, projectId, first.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(followDocumentForActor(owner, projectId, first.id, true)).resolves.toEqual({ following: true });
    await expect(getDocumentForActor(owner, first.id)).resolves.toMatchObject({ following: true });
    await expect(followDocumentForActor(owner, projectId, first.id, false)).resolves.toEqual({ following: false });

    await expect(deleteDocumentForActor(collaborator, projectId, first.id)).resolves.toEqual({ deleted: true });
    await expect(getDocumentForActor(owner, first.id)).rejects.toMatchObject({ status: 404 });
    const replacement = await saveDocumentForActor(collaborator, { projectId, name: "规格.md", markdown: "重新创建" });
    expect(replacement.id).not.toBe(first.id);
    expect(replacement.version).toBe(1);
    await expect(saveDocumentForActor(collaborator, {
      projectId, documentId: first.id, expectedVersion: 1, markdown: "旧草稿",
    })).rejects.toMatchObject({ status: 404 });
  });

  it("validates text by UTF-8 byte length and refuses unsupported filenames and encodings", async () => {
    const { owner, projectId } = scenario();
    await expect(saveDocumentForActor(owner, {
      projectId, name: "长文件.md", markdown: "汉".repeat(Math.floor(maxDocumentBytes / 3) + 1),
    })).rejects.toMatchObject({ status: 413 });
    await expect(saveDocumentForActor(owner, {
      projectId, name: "规格.md", markdown: "\ud800",
    })).rejects.toMatchObject({ code: "INVALID_DOCUMENT_ENCODING" });
    await expect(saveDocumentForActor(owner, {
      projectId, name: "文件夹/规格.md", markdown: "",
    })).rejects.toMatchObject({ code: "INVALID_DOCUMENT_NAME" });
  });
});
