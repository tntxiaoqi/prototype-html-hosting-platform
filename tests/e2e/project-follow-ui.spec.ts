import { expect, test, type Page } from "@playwright/test";

async function openWorkspace(page: Page, account: string, workspace: string) {
  const response = await page.request.post("/api/auth/login", {
    data: { account, password: "Prototype@123" },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto(workspace);
}

const cases = [
  { workspace: "/projects", account: "admin", projectId: "project-1", name: "客户协作工作台" },
  { workspace: "/admin/projects", account: "product01", projectId: "project-3", name: "内容发布协作平台" },
];

for (const { workspace, account, projectId, name } of cases) {
  test(`${workspace} keeps follow status when switching from cards to list`, async ({ page, request }) => {
    expect((await request.post("/api/test/reset")).ok()).toBeTruthy();

    let batchRequests = 0;
    let rejectUnfollow = true;
    const methods: string[] = [];
    await page.route("**/api/project-follows", async (route) => {
      batchRequests += 1;
      await route.fulfill({ json: { projectIds: [projectId] } });
    });
    await page.route("**/api/projects/*/follow", async (route) => {
      const method = route.request().method();
      methods.push(method);
      expect(new URL(route.request().url()).pathname).toBe(`/api/projects/${projectId}/follow`);
      if (method === "DELETE" && rejectUnfollow) {
        rejectUnfollow = false;
        await route.fulfill({ status: 409, json: { message: "暂时无法取消关注" } });
        return;
      }
      await route.fulfill({ json: { following: method === "PUT" } });
    });

    await openWorkspace(page, account, workspace);
    const card = page.locator(".prototype-card").filter({ hasText: name });
    const cardFollow = card.getByRole("button", { name: "关注原型" });
    await expect(cardFollow).toHaveAttribute("aria-pressed", "true", { timeout: 2500 });
    const initialBatchRequests = batchRequests;
    // React can repeat a mount effect in development. View changes should never fetch again.
    expect(initialBatchRequests).toBeGreaterThan(0);
    expect(initialBatchRequests).toBeLessThanOrEqual(2);
    await cardFollow.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("暂时无法取消关注");
    await expect(cardFollow).toHaveAttribute("aria-pressed", "true");
    await cardFollow.click();
    await expect(cardFollow).toHaveAttribute("aria-pressed", "false");
    expect(page.context().pages()).toHaveLength(1);

    await page.getByTitle("列表视图").click();
    const row = page.getByRole("row").filter({ hasText: name });
    const rowFollow = row.getByRole("button", { name: "关注原型" });
    await expect(rowFollow).toHaveAttribute("aria-pressed", "false");
    await rowFollow.click();
    await expect(rowFollow).toHaveAttribute("aria-pressed", "true");
    expect(batchRequests).toBe(initialBatchRequests);
    expect(methods).toEqual(["DELETE", "DELETE", "PUT"]);
  });
}

test("demo mode hides unavailable following without blocking workspace actions", async ({ page }) => {
  const followStatus = page.waitForResponse("**/api/project-follows");
  await openWorkspace(page, "admin", "/projects");
  expect((await followStatus).status()).toBe(409);
  const card = page.locator(".prototype-card").first();
  await expect(card.getByRole("link", { name: "版本历史" })).toBeVisible();
  await expect(card.getByRole("button", { name: "关注原型" })).toHaveCount(0);
  await card.getByRole("button", { name: "更新" }).click();
  await expect(page.getByRole("heading", { name: "更新原型" })).toBeVisible();
});

test("部门原型仅显示我关注的结果，并与搜索和卡片列表视图配合", async ({ page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  await page.route("**/api/project-follows", (route) => route.fulfill({ json: { projectIds: ["project-1"] } }));
  await page.route("**/api/projects/project-1/follow", (route) => route.fulfill({ json: { following: false } }));
  await openWorkspace(page, "admin", "/admin/projects");
  const filter = page.getByRole("checkbox", { name: "我关注的" });
  const cards = page.locator(".prototype-card");
  await expect(cards).toHaveCount(4);
  await page.setViewportSize({ width: 390, height: 860 });
  await expect(filter).toBeInViewport();
  await filter.check();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("客户协作工作台");
  const search = page.getByPlaceholder("搜索原型");
  await search.fill("商品运营");
  await expect(page.getByText("没有符合条件的关注原型")).toBeVisible();
  await search.clear();
  await page.getByTitle("列表视图").click();
  const row = page.getByRole("row").filter({ hasText: "客户协作工作台" });
  await expect(row).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "商品运营管理台" })).toHaveCount(0);
  await row.getByRole("button", { name: "关注原型" }).click();
  await expect(page.getByText("没有符合条件的关注原型")).toBeVisible();
  await filter.uncheck();
  await expect(page.getByRole("row").filter({ hasText: "商品运营管理台" })).toBeVisible();
});
