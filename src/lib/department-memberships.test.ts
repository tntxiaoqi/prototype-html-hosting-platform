import { beforeEach, expect, it, vi } from "vitest";
import { demoStore, resetDemoStore } from "@/lib/demo-store";
import { saveDocumentForActor } from "@/lib/project-documents";
import { canManageProject, canViewProject } from "@/lib/project-permission";

vi.mock("@/lib/env", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/env")>(),
  isDemoMode: true,
}));

beforeEach(resetDemoStore);

it("lets a secondary department member save a document without granting project management", async () => {
  const actor = demoStore.users.find(({ id }) => id === "user-product")!;
  actor.departmentIds = ["dept-collaboration", "dept-data"];
  const project = demoStore.projects.find(({ id }) => id === "project-4")!;
  await expect(saveDocumentForActor(actor, { projectId: project.id, name: "方案.md", markdown: "# 方案" }))
    .resolves.toMatchObject({ name: "方案.md", canShare: false });
  await expect(canManageProject(actor, project)).resolves.toBe(false);
});

it("gives administrators member access through secondary departments and their existing primary management scope", async () => {
  const actor = { ...demoStore.users.find(({ id }) => id === "user-design")!, departmentIds: ["dept-commerce", "dept-data"] };
  const primaryProject = demoStore.projects.find(({ id }) => id === "project-2")!;
  const secondaryProject = demoStore.projects.find(({ id }) => id === "project-4")!;
  const outsideProject = demoStore.projects.find(({ id }) => id === "project-3")!;
  await expect(canViewProject(actor, secondaryProject)).resolves.toBe(true);
  await expect(canManageProject(actor, secondaryProject)).resolves.toBe(false);
  await expect(canManageProject(actor, primaryProject)).resolves.toBe(true);
  await expect(canViewProject(actor, outsideProject)).resolves.toBe(false);
});
