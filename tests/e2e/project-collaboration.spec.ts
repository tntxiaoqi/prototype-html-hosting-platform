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
  await expect(collaboratingCard.getByRole("button", { name: "编辑", exact: true })).toHaveCount(0);
  expect((await collaborator.request.get("/project/P5cd8Nw4/")).status()).toBe(200);
  expect((await collaborator.request.get("/api/projects/project-3/versions")).status()).toBe(200);
  await addDocument(collaborator, "project-3", "协作反馈.md", ["反馈"]);
  expect((await collaborator.request.patch("/api/projects/project-3", { data: { tags: [] } })).status()).toBe(404);
  await collaborator.close();

  const outside = await browser.newPage();
  await login(outside, "designer01");
  await outside.goto("/admin/projects");
  await expect(outside.locator(".prototype-card").filter({ hasText: "内容发布协作平台" })).toHaveCount(0);
  expect((await outside.request.get("/project/P5cd8Nw4/")).status()).toBe(403);
  expect((await outside.request.get("/api/projects/project-3/documents")).status()).toBe(404);
  await outside.close();
});
