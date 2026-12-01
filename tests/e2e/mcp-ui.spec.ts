import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, account: string) {
  const result = await page.request.post("/api/auth/login", {
    data: { account, password: "Prototype@123" },
  });
  expect(result.ok()).toBeTruthy();
}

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

test("部门查看者没有复制其他成员原型 ID 的入口", async ({ page }) => {
  await login(page, "product01");
  await page.goto("/admin/projects");
  const card = page.locator(".prototype-card").first();
  await expect(card.getByRole("link", { name: "版本历史" })).toBeVisible();
  await expect(card.getByRole("button", { name: "复制原型 ID" })).toHaveCount(0);
  await page.getByTitle("列表视图").click();
  await expect(page.getByRole("button", { name: "复制原型 ID" })).toHaveCount(0);
});
