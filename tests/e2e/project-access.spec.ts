import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, account: string, path = "/login") {
  await page.goto(path);
  await page.getByLabel("账号").fill(account);
  await page.locator('input[name="password"]').fill("Prototype@123");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.locator('[data-proto-app][data-hydrated="true"]').waitFor();
}

test("申请弹窗在桌面、手机和低高度窗口保留标题和操作区留白", async ({ page, request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
  await login(page, "data01");
  await page.goto("/admin/projects");
  await page.getByRole("button", { name: "申请查看", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "申请查看" });
  await dialog.getByLabel("申请理由", { exact: false }).fill("协作验收");
  for (const [width, height] of [[1280, 840], [390, 780], [320, 360]]) {
    await page.setViewportSize({ width, height });
    const layout = await dialog.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const title = node.querySelector("h2")!.getBoundingClientRect();
      const button = node.querySelector("footer button:last-child")!.getBoundingClientRect();
      const input = node.querySelector("textarea")!.getBoundingClientRect();
      return {
        top: title.top - box.top, bottom: box.bottom - button.bottom,
        left: Math.abs(input.left - title.left), right: Math.abs(input.right - button.right),
        overflow: node.scrollWidth - node.clientWidth,
      };
    });
    expect(layout.top).toBeGreaterThanOrEqual(12);
    expect(layout.bottom).toBeGreaterThanOrEqual(12);
    expect(Math.max(layout.left, layout.right, layout.overflow)).toBeLessThanOrEqual(1);
    await expect(dialog.getByRole("button", { name: "提交申请" })).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("跨部门查找、拒绝重申、审批、普通成员协作及撤销", async ({ page, browser, request }) => {
  test.setTimeout(100_000);
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
  await login(page, "data01");
  const project = "/api/projects/project-3";
  const url = project + "/access-requests";
  await page.goto("/admin/projects");
  const card = page.locator(".prototype-card").filter({ hasText: "内容发布协作平台" });
  await expect(card.getByRole("button", { name: "申请查看" })).toBeVisible();
  await expect(card.getByRole("button", { name: "下载原型" })).toHaveCount(0);
  await expect.poll(() => card.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByLabel("仅看有权限的").check();
  await expect(card).toHaveCount(0);
  await page.getByLabel("仅看有权限的").uncheck();
  await page.getByRole("button", { name: "客户协作工作台", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "申请查看" })).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByPlaceholder("搜索原型").fill("内容发布");
  await expect(page.locator(".prototype-card")).toHaveCount(1);
  expect((await page.request.get("/project/P5cd8Nw4/")).status()).toBe(403);
  expect((await page.request.get(url)).status()).toBe(404);
  expect((await page.request.post(url, { data: { reason: "长".repeat(201) } })).status()).toBe(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await card.locator(".prototype-preview").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("数据产品经理");
  await dialog.getByLabel("申请理由", { exact: false }).fill("一起验收");
  await dialog.getByRole("button", { name: "提交申请" }).click();
  await expect(card.getByRole("button", { name: "申请中" })).toBeVisible();
  expect((await page.request.post(url, { data: {} })).status()).toBe(409);
  expect((await page.request.get(project + "/download")).status()).toBe(404);
  const owner = await browser.newPage();
  await login(owner, "admin");
  await owner.goto("/notifications");
  await expect(owner.getByText(/一起验收/)).toHaveCount(1);
  await owner.getByRole("link", { name: /查看申请 内容发布/ }).click();
  await owner.getByRole("button", { name: "拒绝", exact: true }).click();
  await owner.getByLabel("拒绝原因", { exact: false }).fill("请补充用途");
  await owner.getByRole("button", { name: "确认拒绝" }).click();
  await expect(owner.getByText("已拒绝", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByTitle("列表视图").click();
  const row = page.getByRole("row").filter({ hasText: "内容发布协作平台" });
  await row.getByRole("button", { name: "重新申请" }).click();
  await dialog.getByRole("button", { name: "提交申请" }).click();
  await expect(row.getByRole("button", { name: "申请中" })).toBeVisible();
  const [pending] = (await (await owner.request.get(url)).json()).requests;
  const api = "/api/access-requests/" + pending.id;
  expect((await page.request.patch(api, { data: { action: "approve" } })).status()).toBe(404);
  const approver = await browser.newPage();
  await login(approver, "admin", "/notifications/access/" + pending.id);
  await approver.getByRole("button", { name: "同意", exact: true }).click();
  await expect(approver.getByText("已通过", { exact: true })).toBeVisible();
  expect((await owner.request.patch(api, { data: { action: "reject" } })).status()).toBe(409);
  await page.goto("/notifications");
  await expect(page.getByText("原型查看申请已通过", { exact: true })).toBeVisible();
  await page.goto("/admin/projects");
  await expect(card.getByRole("button", { name: "下载原型" })).toBeVisible();
  await expect(card.getByRole("button", { name: "授权管理" })).toHaveCount(0);
  for (const suffix of ["/download", "/share", "/versions", "/documents"]) {
    expect((await page.request.get(project + suffix)).status()).toBe(200);
  }
  expect((await page.request.get("/project/P5cd8Nw4/")).status()).toBe(200);
  expect((await page.request.post(project + "/tags", { data: { tags: ["跨部门"] } })).ok()).toBeTruthy();
  expect((await page.request.patch(project, { data: { name: "重命名" } })).status()).toBe(404);
  await owner.goto("/projects");
  await owner.locator(".prototype-card").filter({ hasText: "内容发布协作平台" }).getByRole("button", { name: "授权管理" }).click();
  await owner.getByRole("button", { name: /已授权/ }).click();
  await owner.getByRole("button", { name: "撤销授权" }).click();
  await owner.getByRole("button", { name: "确认撤销" }).click();
  await expect(owner.getByText("暂无个人授权")).toBeVisible();
  expect((await page.request.get(project + "/download")).status()).toBe(404);
  await page.reload();
  await expect(card.getByRole("button", { name: "申请查看" })).toBeVisible();
  await page.goto("/notifications");
  await expect(page.getByText("原型个人授权已撤销")).toBeVisible();
  await owner.close();
  await approver.close();
});
