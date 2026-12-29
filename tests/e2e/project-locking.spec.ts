import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, account: string) {
  const response = await page.request.post("/api/auth/login", {
    data: { account, password: "Prototype@123" },
  });
  expect(response.ok()).toBeTruthy();
}

test.beforeEach(async ({ request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
});

test("负责人确认完成后开发版本锁定", async ({ browser }) => {
  const manager = await browser.newPage();
  const responsibleA = await browser.newPage();
  const responsibleB = await browser.newPage();
  await login(manager, "admin");
  await login(responsibleA, "product01");
  await login(responsibleB, "designer01");

  const configure = await manager.request.patch("/api/projects/project-1/responsibles", {
    data: { userIds: ["user-product", "user-design"] },
  });
  expect(configure.ok()).toBeTruthy();
  expect((await configure.json()).state.effectiveVersion).toBe(1);

  const request = await manager.request.post("/api/projects/project-1/lock-requests", {
    data: { targetVersion: 1 },
  });
  expect(request.ok()).toBeTruthy();

  const pendingA = await responsibleA.request.get("/api/lock-requests/pending");
  const pendingBody = await pendingA.json();
  expect(pendingBody.requests).toHaveLength(1);
  const requestId = pendingBody.requests[0]?.id;
  expect(requestId).toBeTruthy();

  const confirmA = await responsibleA.request.patch(`/api/projects/project-1/lock-requests/${requestId}`, {
    data: { action: "confirm" },
  });
  expect(confirmA.ok()).toBeTruthy();
  expect((await confirmA.json()).state.pendingRequest).not.toBeNull();

  const confirmB = await responsibleB.request.patch(`/api/projects/project-1/lock-requests/${requestId}`, {
    data: { action: "confirm" },
  });
  expect(confirmB.ok()).toBeTruthy();
  const state = (await confirmB.json()).state;
  expect(state.pendingRequest).toBeNull();
  expect(state.lockedVersion).toBe(1);
  expect(state.effectiveVersion).toBe(1);

  await manager.goto("/projects/project-1/versions");
  await expect(manager.getByText("开发版本 V1", { exact: true })).toBeVisible();

  await Promise.all([manager.close(), responsibleA.close(), responsibleB.close()]);
});

test("申请人是负责人时自动确认并跳过待确认通知", async ({ browser }) => {
  const manager = await browser.newPage();
  const responsible = await browser.newPage();
  await login(manager, "admin");
  await login(responsible, "product01");

  const configure = await manager.request.patch("/api/projects/project-1/responsibles", {
    data: { userIds: ["user-admin", "user-product"] },
  });
  expect(configure.ok()).toBeTruthy();

  const create = await manager.request.post("/api/projects/project-1/lock-requests", {
    data: { targetVersion: 1 },
  });
  expect(create.ok()).toBeTruthy();
  const created = await create.json();
  expect(created.request.status).toBe("pending");
  expect(created.request.confirmations.find((item: { userId: string }) => item.userId === "user-admin")?.status).toBe("confirmed");

  const managerPending = await manager.request.get("/api/lock-requests/pending");
  expect((await managerPending.json()).requests).toHaveLength(0);
  const responsiblePending = await responsible.request.get("/api/lock-requests/pending");
  expect((await responsiblePending.json()).requests).toHaveLength(1);

  const requestId = created.request.id;
  const confirm = await responsible.request.patch(`/api/projects/project-1/lock-requests/${requestId}`, {
    data: { action: "confirm" },
  });
  expect(confirm.ok()).toBeTruthy();
  expect((await confirm.json()).request.status).toBe("completed");

  await Promise.all([manager.close(), responsible.close()]);
});

test("负责人列表弹窗默认选中上传人并支持部门搜索", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/projects");
  const card = page.locator(".prototype-card").filter({ hasText: "客户协作工作台" });
  await card.getByRole("button", { name: "设置负责人 客户协作工作台" }).click();
  await expect(page.getByRole("heading", { name: "设置项目负责人" })).toBeVisible();
  await expect(page.getByText("演示管理员", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "添加负责人" }).click();
  const picker = page.getByRole("dialog", { name: "添加项目负责人" });
  await expect(picker).toBeVisible();
  await expect(page.getByRole("heading", { name: "设置项目负责人" })).toBeVisible();
  await expect(picker.getByRole("group", { name: "员工列表" })).toBeVisible();
  await expect(picker.getByRole("button", { name: /产品中心/ }).first()).toBeVisible();
  await picker.getByLabel("搜索员工").fill("product01");
  await expect(picker.getByText("产品经理", { exact: true })).toBeVisible();
  await picker.locator("label.responsibles-option").filter({ hasText: "产品经理" }).click();
  await picker.getByRole("button", { name: "完成添加" }).click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator(".responsibles-chip").filter({ hasText: "产品经理" })).toBeVisible();
  await page.getByRole("button", { name: "取消" }).click();
});
