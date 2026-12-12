import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, account: string) {
  const result = await page.request.post("/api/auth/login", {
    data: { account, password: "Prototype@123" },
  });
  expect(result.ok()).toBeTruthy();
}

test("MCP 使用说明在窄屏可阅读并复制示例", async ({ page, context }) => {
  await page.request.post("/api/test/reset");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "admin");
  await page.goto("/mcp");
  await expect(page.getByRole("heading", { name: "使用说明" })).toBeVisible();
  const example = page.getByRole("article").filter({ hasText: "把多张图片存为一份文档" });
  await example.getByRole("button", { name: /复制示例/ }).click();
  await expect(example.getByRole("button", { name: "已复制" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("合成一份");
  await page.getByText("AI 找不到我的文件", { exact: true }).click();
  await expect(page.getByText("先把文件移到配置时选的工作区目录", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("原型管理员可复制卡片和列表中的原型 ID", async ({ context, page }) => {
  const reset = await page.request.post("/api/test/reset");
  expect(reset.ok()).toBeTruthy();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "admin");

  for (const workspace of ["/projects", "/admin/projects"]) {
    await page.goto(workspace);
    const card = page.locator(".prototype-card").filter({ hasText: "客户协作工作台" });
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await card.getByRole("button", { name: "复制原型 ID" }).click();
    await expect(page.getByText("原型 ID 已复制")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("project-1");

    await page.getByTitle("列表视图").click();
    const row = page.getByRole("row").filter({ hasText: "客户协作工作台" });
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await row.getByRole("button", { name: "复制原型 ID" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("project-1");
  }

  await page.getByRole("link", { name: "MCP 接入" }).click();
  const heading = page.getByRole("heading", { name: "MCP 接入" });
  const unavailable = page.getByRole("status").filter({ hasText: "MCP 接入暂不可用" });
  await expect(heading).toBeVisible();
  await expect(unavailable).toBeVisible();

  // The workspace fills the viewport, but an unavailable state should stay close to its heading.
  const headingBox = await heading.boundingBox();
  const unavailableBox = await unavailable.boundingBox();
  expect(unavailableBox!.y - headingBox!.y).toBeLessThan(160);
  expect(unavailableBox!.height).toBeLessThan(160);
});

test("部门查看者可复制其他成员的原型 ID", async ({ context, page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "product01");
  await page.goto("/admin/projects");
  const card = page.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await expect(card.getByRole("link", { name: "版本历史" })).toBeVisible();
  await page.getByTitle("列表视图").click();
  const row = page.getByRole("row").filter({ hasText: "内容发布协作平台" });
  await row.getByRole("button", { name: "复制原型 ID" }).click();
  await expect(page.getByText("原型 ID 已复制")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("project-3");
});
