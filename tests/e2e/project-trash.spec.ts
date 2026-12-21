import { expect, test } from "@playwright/test";

test.describe("协作文档保护", () => {
  const project = "/api/projects/project-3";
  const name = "内容发布协作平台";
  const check = `${project}/delete-check`;
  const documents = `${project}/documents`;

  test.beforeEach(async ({ page, request }) => {
    expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
    for (const [client, account] of [[page.request, "admin"], [request, "product01"]] as const) {
      expect((await client.post("/api/auth/login", { data: { account, password: "Prototype@123" } })).ok()).toBeTruthy();
    }
  });

  test("两个工作区直接提示无法删除，更新后保留其他成员的文档", async ({ page, request }) => {
    const created = await request.post(documents, { data: { name: "协作.md", markdown: "# 协作说明" } });
    expect(created.ok()).toBeTruthy();
    const { id } = await created.json();
    const owner = page.request;
    expect((await owner.delete(project)).status()).toBe(409);
    expect((await request.get(check)).status()).toBe(404);
    expect((await request.delete(project)).status()).toBe(404);
    for (const path of ["/projects", "/admin/projects"]) {
      await page.goto(path);
      await page.locator('[data-proto-app][data-hydrated="true"]').waitFor();
      await page.getByRole("button", { name: `删除原型 ${name}` }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText("其他成员");
      await expect(dialog.getByRole("button", { name: "移入回收站" })).toHaveCount(0);
      await dialog.getByRole("button", { name: "更新原型" }).click();
      await expect(page.getByRole("dialog", { name: "更新原型" })).toBeVisible();
    }
    const updated = await owner.post(`${project}/file`, { multipart: {
      file: { name: "update.html", mimeType: "text/html", buffer: Buffer.from("<html><body>Updated</body></html>") },
    } });
    expect(updated.ok(), await updated.text()).toBeTruthy();
    expect(await (await owner.get(`${documents}/${id}`)).json()).toMatchObject({ markdown: "# 协作说明" });
    expect((await owner.delete(project)).status()).toBe(409);
    expect((await request.delete(`${documents}/${id}`)).ok()).toBeTruthy();
    expect((await owner.delete(project)).ok()).toBeTruthy();
  });

  test("确认期间出现协作版本时重新拦截，负责人再编辑也不能覆盖保护", async ({ page, request }) => {
    const owner = page.request;
    const created = await owner.post(documents, { data: { name: "需求.md", markdown: "v1" } });
    expect(created.ok()).toBeTruthy();
    const doc = `${documents}/${(await created.json()).id}`;
    await page.goto("/projects");
    await page.locator('[data-proto-app][data-hydrated="true"]').waitFor();
    await page.getByRole("button", { name: `删除原型 ${name}` }).click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "移入回收站" });
    await expect(confirm).toBeVisible();
    expect((await request.patch(doc, { data: { expectedVersion: 1, markdown: "v2" } })).ok()).toBeTruthy();
    await confirm.click();
    await expect(dialog).toContainText("其他成员");
    await dialog.getByRole("button", { name: "知道了" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await owner.patch(doc, { data: { expectedVersion: 2, markdown: "v3" } })).ok()).toBeTruthy();
    expect(await (await owner.get(check)).json()).toMatchObject({ canDelete: false });
    expect((await owner.delete(project)).status()).toBe(409);
    expect((await owner.delete(`${doc}/versions/2`)).ok()).toBeTruthy();
    expect(await (await owner.get(check)).json()).toMatchObject({ canDelete: true });
    expect((await owner.delete(project)).ok()).toBeTruthy();
  });
});

test("管理员删除原型后，负责人可从回收站恢复原型和文档", async ({ page, browser, baseURL }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  const ownerContext = await browser.newContext({ baseURL });
  const owner = ownerContext.request;
  try {
    expect((await page.request.post("/api/auth/login", { data: { account: "admin", password: "Prototype@123" } })).ok()).toBeTruthy();
    expect((await owner.post("/api/auth/login", { data: { account: "product01", password: "Prototype@123" } })).ok()).toBeTruthy();
    const uploaded = await owner.post("/api/projects", { multipart: {
      name: "回收站测试原型",
      file: { name: "demo.html", mimeType: "text/html", buffer: Buffer.from("<html><body>Recycle test</body></html>") },
    } });
    expect(uploaded.ok(), await uploaded.text()).toBeTruthy();
    const { project: prototype } = await uploaded.json();
    const project = `/api/projects/${prototype.id}`;
    const created = await owner.post(`${project}/documents`, { data: { name: "回收测试.md", markdown: "# 保留正文" } });
    expect(created.ok(), await created.text()).toBeTruthy();
    const { id } = await created.json();
    expect((await page.request.delete(project)).ok()).toBeTruthy();
    expect((await page.request.delete(project)).ok()).toBeTruthy();
    expect((await owner.get(`${project}/documents/${id}`)).status()).toBe(404);
    expect((await owner.get(`${project}/download`)).status()).toBe(404);
    await page.goto("/projects/trash");
    await expect(page.getByRole("heading", { name: "回收站" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "回收站测试原型" })).toContainText("演示管理员");
    const ownerPage = await ownerContext.newPage();
    await ownerPage.goto("/projects/trash");
    await ownerPage.getByRole("button", { name: "恢复原型 回收站测试原型" }).click();
    await expect(ownerPage.getByText("已恢复「回收站测试原型」。")).toBeVisible();
    expect((await owner.post(`${project}/restore`)).ok()).toBeTruthy();
    expect((await owner.get(`${project}/documents/${id}`)).ok()).toBeTruthy();
    expect((await owner.get(`${project}/download`)).ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByText("回收站为空")).toBeVisible();
  } finally {
    await ownerContext.close();
  }
});

test("从回收站恢复原分享地址后需要重新验证密码", async ({ page, request }) => {
  expect((await request.post("/api/test/reset")).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", { data: { account: "admin", password: "Prototype@123" } })).ok()).toBeTruthy();
  const share = "/share/s8Lw2Kp9/";
  const project = "/api/projects/project-1";
  const unlock = () => request.post(share, { form: { password: "prototype_demo" }, maxRedirects: 0 });
  expect((await unlock()).status()).toBe(303);
  expect(await (await request.get(share)).text()).not.toContain("设置了分享密码");
  expect((await page.request.delete(project)).ok()).toBeTruthy();
  expect((await request.get(share)).status()).toBe(404);
  expect((await unlock()).status()).toBe(404);
  expect((await page.request.post(`${project}/restore`)).ok()).toBeTruthy();
  expect(await (await request.get(share)).text()).toContain("设置了分享密码");
  expect((await unlock()).status()).toBe(303);
  expect(await (await request.get(share)).text()).not.toContain("设置了分享密码");
});
