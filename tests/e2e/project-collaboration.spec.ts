import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, account: string) {
  await page.goto("/login");
  await page.getByLabel("账号").fill(account);
  await page.locator('input[name="password"]').fill("Prototype@123");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.locator('[data-proto-app][data-hydrated="true"]').waitFor();
}

async function addDocument(page: Page, projectId: string, name: string, tags: string[]) {
  const response = await page.request.post(`/api/projects/${projectId}/documents`, {
    data: { name, kind: "product", markdown: "# 验收", tags },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

test("协作部门可查看同一原型，标签匹配原型自身且取交集", async ({ browser, page, request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
  await login(page, "admin");
  await page.goto("/admin/projects");
  const target = page.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await target.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByText("协作产品组（所属部门）").filter({ visible: true })).toBeVisible();
  await editor.getByText("选择部门", { exact: true }).click();
  await editor.getByLabel("数据产品组", { exact: true }).check();
  await editor.getByLabel("产品中心", { exact: true }).check();
  const tags = editor.getByRole("searchbox", { name: "搜索或添加标签" });
  await tags.fill("流程");
  await tags.press("Enter");
  await tags.fill("页面");
  await tags.press("Enter");
  await editor.getByRole("button", { name: "确认", exact: true }).click();
  await expect(editor).toHaveCount(0);

  const invalid = await page.request.patch("/api/projects/project-3", { data: { tags: ["长".repeat(33)] } });
  expect(invalid.status()).toBe(400);
  const normalized = await page.request.patch("/api/projects/project-3", {
    data: { tags: ["流程", "页面", "  QA  ", "qa", "Cafe\u0301", "Café"] },
  });
  expect(normalized.ok()).toBeTruthy();
  expect((await normalized.json()).project.tags).toEqual(["流程", "页面", "qa", "café"]);
  expect((await page.request.patch("/api/projects/project-4", { data: { tags: ["流程"] } })).ok()).toBeTruthy();
  await addDocument(page, "project-4", "旧标签.md", ["流程", "页面", "仅文档"]);
  await page.reload();
  await expect(target).toHaveCount(1);
  await page.getByRole("button", { name: /^数据产品组/ }).click();
  await expect(target).toHaveCount(1);
  await page.getByRole("button", { name: /^全部/ }).click();
  await expect(target).toHaveCount(1);
  await expect(page.locator(".prototype-card").filter({ hasText: "数据分析驾驶舱" })).toHaveCount(1);
  await page.getByText("原型标签", { exact: true }).click();
  await expect(page.getByLabel("仅文档", { exact: true })).toHaveCount(0);
  await page.getByLabel("流程", { exact: true }).check();
  await expect(page.locator(".prototype-card")).toHaveCount(2);
  await page.getByLabel("页面", { exact: true }).check();
  await expect(page.locator(".prototype-card")).toHaveCount(1);
  await expect(target.getByRole("link", { name: "文档" })).toBeVisible();
  const actions = target.getByRole("group", { name: "原型操作" });
  await expect(actions.getByRole("button", { name: "复制原型 ID", exact: true })).toBeVisible();
  await expect(actions.getByRole("button", { name: /^删除原型/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(actions.getByRole("button", { name: "编辑", exact: true })).toBeVisible();
  expect(await actions.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBeTruthy();

  const collaborator = await browser.newPage();
  await login(collaborator, "data01");
  await collaborator.goto("/admin/projects");
  const collaboratingCard = collaborator.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await expect(collaboratingCard).toHaveCount(1);
  const collaboratorActions = collaboratingCard.getByRole("group", { name: "原型操作" });
  await collaborator.setViewportSize({ width: 390, height: 844 });
  await expect(collaboratorActions.getByRole("button", { name: "下载原型" })).toBeVisible();
  expect(await collaboratorActions.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBeTruthy();
  for (const name of ["更新", "公开", "删除原型 内容发布协作平台"]) {
    await expect(collaboratorActions.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await collaboratorActions.getByRole("button", { name: "编辑", exact: true }).click();
  const collaboratorEditor = collaborator.getByRole("dialog", { name: "编辑标签" });
  await expect(collaboratorEditor.getByRole("list", { name: "原型标签" })).toContainText("流程");
  await expect(collaboratorEditor.getByRole("button", { name: "移除标签 流程" })).toHaveCount(0);
  await collaboratorEditor.getByRole("button", { name: "取消" }).click();
  expect((await collaborator.request.get("/project/P5cd8Nw4/")).status()).toBe(200);
  expect((await collaborator.request.get("/api/projects/project-3/download")).status()).toBe(200);
  expect((await collaborator.request.get("/api/projects/project-3/versions")).status()).toBe(200);
  await addDocument(collaborator, "project-3", "协作反馈.md", ["反馈"]);
  expect((await collaborator.request.patch("/api/projects/project-3", { data: { tags: [] } })).status()).toBe(404);
  expect((await collaborator.request.patch("/api/projects/project-3", {
    data: { name: "修改名称", shareEnabled: false },
  })).status()).toBe(404);
  const appended = await Promise.all([" QA ", "协作反馈", "待回归"].map((tag) =>
    collaborator.request.post("/api/projects/project-3/tags", { data: { tags: [tag] } }),
  ));
  for (const response of appended) expect(response.ok(), await response.text()).toBeTruthy();
  await collaborator.reload();
  await expect(collaboratingCard.getByRole("list", { name: "原型标签" }).getByRole("listitem")).toHaveCount(6);
  await expect(collaboratingCard.getByRole("list", { name: "原型标签" })).toContainText("协作反馈");
  await expect(collaboratingCard.getByRole("list", { name: "原型标签" })).toContainText("待回归");

  const shareSettings = await collaborator.request.get("/api/projects/project-3/share");
  expect(shareSettings.ok(), await shareSettings.text()).toBeTruthy();
  expect((await shareSettings.json()).share.shareEnabled).toBe(true);
  await collaboratorActions.getByRole("button", { name: "分享", exact: true }).click();
  const shareDialog = collaborator.getByRole("dialog", { name: "分享设置" });
  await expect(shareDialog.getByRole("switch", { name: "开启分享" })).toBeChecked();
  await shareDialog.getByLabel("访问密码").fill("Review@2026");
  await shareDialog.getByRole("button", { name: "确认", exact: true }).click();
  await expect(shareDialog).toHaveCount(0);
  const ownerSettings = await page.request.get("/api/projects/project-3/share");
  const { share } = await ownerSettings.json();
  expect(share).toMatchObject({ shareEnabled: true, sharePassword: "Review@2026" });

  const guest = await browser.newPage();
  const sharePath = `/share/${share.shareCode}/`;
  await guest.goto(sharePath);
  await expect(guest.getByRole("heading", { name: "访问受保护的原型" })).toBeVisible();
  await guest.getByLabel("访问密码").fill("Review@2026");
  await guest.getByRole("button", { name: "访问原型" }).click();
  await expect(guest.locator(".top")).toContainText("内容发布协作平台");
  const update = await collaborator.request.patch("/api/projects/project-3", {
    data: { shareExpiresAt: new Date(Date.now() + 86_400_000).toISOString() },
  });
  expect(update.ok()).toBeTruthy();
  expect((await update.json()).share.sharePassword).toBe("Review@2026");
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "访问受保护的原型" })).toBeVisible();
  expect((await collaborator.request.patch("/api/projects/project-3", { data: { shareEnabled: false } })).ok()).toBeTruthy();
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "分享已关闭" })).toBeVisible();
  await guest.close();
  await collaborator.close();

  const outside = await browser.newPage();
  await login(outside, "designer01");
  await outside.goto("/admin/projects");
  await expect(outside.locator(".prototype-card").filter({ hasText: "内容发布协作平台" }).getByRole("button", { name: "申请查看" })).toBeVisible();
  expect((await outside.request.get("/project/P5cd8Nw4/")).status()).toBe(403);
  expect((await outside.request.get("/api/projects/project-3/download")).status()).toBe(404);
  expect((await outside.request.get("/api/projects/project-3/share")).status()).toBe(404);
  expect((await outside.request.patch("/api/projects/project-3", { data: { shareEnabled: true } })).status()).toBe(404);
  expect((await outside.request.post("/api/projects/project-3/tags", { data: { tags: ["其他部门"] } })).status()).toBe(404);
  expect((await outside.request.get("/api/projects/project-3/documents")).status()).toBe(404);
  await outside.close();
});

test("部门成员和负责人可同时修改标签与分享设置", async ({ browser, page, request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
  await login(page, "admin");
  const projectPath = "/api/projects/project-3";
  expect((await page.request.patch(projectPath, {
    data: { collaborationDepartmentIds: ["dept-data"], tags: ["原标签"] },
  })).ok()).toBeTruthy();
  await page.goto("/projects");
  const ownerCard = page.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await ownerCard.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByRole("button", { name: "移除标签 原标签" }).click();
  const tagInput = editor.getByRole("searchbox", { name: "搜索或添加标签" });
  await tagInput.fill("负责人标签");
  await tagInput.press("Enter");

  const collaborator = await browser.newPage();
  await login(collaborator, "data01");
  expect((await collaborator.request.post(`${projectPath}/tags`, { data: { tags: ["协作标签"] } })).ok()).toBeTruthy();
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(ownerCard.getByRole("list", { name: "原型标签" })).toHaveText("协作标签负责人标签");

  await collaborator.goto("/admin/projects");
  const collaboratorCard = collaborator.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await collaboratorCard.getByRole("button", { name: "分享", exact: true }).click();
  const dialog = collaborator.getByRole("dialog", { name: "分享设置" });
  await expect(dialog.getByRole("switch", { name: "开启分享" })).toBeChecked();
  expect((await page.request.patch(projectPath, { data: { shareEnabled: false } })).ok()).toBeTruthy();
  await dialog.getByLabel("访问密码").fill("Updated@2026");
  await dialog.getByRole("button", { name: "确认", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const { share } = await (await page.request.get(`${projectPath}/share`)).json();
  expect(share).toMatchObject({ shareEnabled: false, sharePassword: "Updated@2026" });
  await collaborator.close();
});
