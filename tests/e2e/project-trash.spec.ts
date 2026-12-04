import { expect, test } from "@playwright/test";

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
