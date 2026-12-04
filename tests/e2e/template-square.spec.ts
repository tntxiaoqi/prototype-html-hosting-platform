import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext } from "@playwright/test";
import JSZip from "jszip";

const appPath = (path: string) => (process.env.E2E_BASE_PATH ?? "") + path;
const templates = appPath("/api/templates");
const square = appPath("/templates");

async function login(request: APIRequestContext, account: string) {
  const response = await request.post(appPath("/api/auth/login"), {
    data: { account, password: "Prototype@123" },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(appPath("/api/test/reset"))).ok()).toBeTruthy();
});

test("替换文件保留模板身份，失败后继续提供原文件，成功后更新截图", async ({ page, browser, baseURL, request }) => {
  test.setTimeout(60_000);
  await login(page.request, "admin");
  const member = await browser.newContext({ baseURL });
  try {
    await login(member.request, "product01");
    const memberPage = await member.newPage();
    const first = Buffer.from('<!doctype html><body style="background: #eed991">Original template</body>');
    const next = Buffer.from(`<!doctype html><body style="background: #baefea">Updated template</body><!--${"x".repeat(11 * 1024 * 1024)}-->`);
    const uploaded = await page.request.post(templates, { multipart: {
      name: "替换案例", description: "原始简介",
      file: { name: "original.html", mimeType: "text/html", buffer: first },
    } });
    expect(uploaded.status(), await uploaded.text()).toBe(201);
    const { template } = await uploaded.json();
    const path = `${templates}/${template.id}`;
    const viewPath = appPath(`/templates/${template.id}/preview`);
    const replacement = { name: "updated.html", mimeType: "text/html", buffer: next };
    expect((await member.request.patch(path, { data: { name: "不应保存", description: "" } })).status()).toBe(403);
    expect((await member.request.post(`${path}/file`, { multipart: { file: replacement } })).status()).toBe(403);

    await page.goto(square);
    const card = page.getByRole("article");
    const image = card.locator("img");
    await expect(image).toBeVisible({ timeout: 25_000 });
    const originalCapture = (await image.getAttribute("src"))!;
    expect((await request.get(originalCapture)).status()).toBe(401);
    const screenshot = await member.request.get(originalCapture);
    expect(screenshot.headers()["content-type"]).toBe("image/webp");
    const originalImage = await screenshot.body();
    await memberPage.goto(viewPath);
    await expect(memberPage.frameLocator("iframe").getByText("Original template")).toBeVisible();
    const originalAsset = (await memberPage.locator("iframe").getAttribute("src"))!;

    await card.getByRole("button", { name: "编辑模板 替换案例" }).click();
    await page.getByRole("dialog").getByLabel("模板名称").fill("调整后的名称");
    await page.getByRole("dialog").getByLabel("模板简介").fill("调整后的简介");
    await page.getByRole("button", { name: "保存" }).click();
    await expect(card.getByRole("heading", { name: "调整后的名称" })).toBeVisible();
    await expect(image).toHaveAttribute("src", originalCapture);
    await expect(card.locator("time")).not.toHaveAttribute("datetime", template.updatedAt);

    await card.getByRole("button", { name: "更新模板文件 调整后的名称" }).click();
    const dialog = page.getByRole("dialog");
    const invalid = new JSZip().file("README.txt", "missing entry");
    await dialog.locator('input[type="file"]').first().setInputFiles({
      name: "invalid.zip", mimeType: "application/zip", buffer: await invalid.generateAsync({ type: "nodebuffer" }),
    });
    await dialog.getByRole("button", { name: "确认更新" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    expect(await (await member.request.get(`${path}/download`)).body()).toEqual(first);

    await dialog.locator('input[type="file"]').first().setInputFiles(replacement);
    await dialog.getByRole("button", { name: "确认更新" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(card).toContainText("调整后的简介");
    await expect(card.getByRole("link", { name: "查看", exact: true })).toHaveAttribute("href", viewPath);
    expect((await (await member.request.get(`${path}/download`)).body()).equals(next)).toBe(true);
    await memberPage.reload();
    await expect(memberPage.frameLocator("iframe").getByText("Updated template")).toBeVisible();
    expect((await member.request.get(originalAsset)).status()).toBe(404);
    await page.bringToFront();
    await expect(image).toHaveAttribute("src", new RegExp(`/screenshot\\?v=(?!${template.id}$)[0-9a-f-]+$`), { timeout: 25_000 });
    const updatedCapture = (await image.getAttribute("src"))!;
    expect(updatedCapture).not.toBe(originalCapture);
    expect((await member.request.get(originalCapture)).status()).toBe(404);
    const updatedImage = await member.request.get(updatedCapture);
    expect(updatedImage.headers()["content-type"]).toBe("image/webp");
    expect(await updatedImage.body()).not.toEqual(originalImage);
    await memberPage.setViewportSize({ width: 390, height: 844 });
    await memberPage.goto(square);
    await expect(memberPage.getByRole("button", { name: /编辑模板|更新模板文件|删除模板/ })).toHaveCount(0);
    await expect(memberPage.getByRole("link", { name: "查看", exact: true })).toBeVisible();
    expect(await memberPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await member.close();
  }
});

test("管理员可上传和删除，普通用户可以预览并下载原始 HTML", async ({ page, browser, baseURL, request }) => {
  const member = await browser.newContext({ baseURL });
  const superAdmin = await browser.newContext({ baseURL });
  try {
    await login(page.request, "designer01");
    await login(member.request, "product01");
    await login(superAdmin.request, "admin");
    const html = Buffer.from('<!doctype html><html lang="zh"><meta charset="utf-8"><button onclick="this.textContent=\'已完成\'">执行操作</button></html>');
    const file = { name: "产品基础模板.htm", mimeType: "text/html", buffer: html };
    expect((await request.get(square, { maxRedirects: 0 })).status()).toBe(307);
    expect((await request.post(templates, { multipart: { file } })).status()).toBe(401);
    expect((await member.request.post(templates, { multipart: { file } })).status()).toBe(403);

    await page.goto(appPath("/projects"));
    await page.getByRole("link", { name: "模板广场" }).click();
    await expect(page.getByText("暂无模板")).toBeVisible();
    const upload = page.getByRole("button", { name: "上传模板", exact: true });
    await upload.click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[type="file"]').first().setInputFiles(file);
    await dialog.getByLabel("模板简介").fill("供产品经理搭建工作台");
    await dialog.getByRole("button", { name: "确认上传" }).click();
    const card = page.getByRole("article").filter({ hasText: "产品基础模板" });
    await expect(card).toContainText("供产品经理搭建工作台");
    const downloadPath = (await card.getByRole("link", { name: "下载" }).getAttribute("href"))!;
    const previewPath = (await card.getByRole("link", { name: "查看", exact: true }).getAttribute("href"))!;
    const templatePath = downloadPath.replace(/\/download$/, "");
    expect((await request.get(downloadPath)).status()).toBe(401);
    expect((await request.get(previewPath, { maxRedirects: 0 })).status()).toBe(307);
    expect((await member.request.delete(templatePath)).status()).toBe(403);

    const memberPage = await member.newPage();
    await memberPage.goto(square);
    await expect(memberPage.getByRole("button", { name: "上传模板" })).toHaveCount(0);
    await expect(memberPage.getByRole("button", { name: /删除模板/ })).toHaveCount(0);
    await memberPage.getByRole("textbox", { name: "搜索模板" }).fill("无匹配项");
    await expect(memberPage.getByText("没有匹配的模板")).toBeVisible();
    await memberPage.getByRole("textbox", { name: "搜索模板" }).fill("产品");
    const downloadEvent = memberPage.waitForEvent("download");
    await memberPage.getByRole("link", { name: "下载" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe(file.name);
    expect(await readFile((await download.path())!)).toEqual(html);
    await memberPage.getByRole("link", { name: "查看", exact: true }).click();
    const iframe = memberPage.locator("iframe");
    const contentPath = (await iframe.getAttribute("src"))!;
    await expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
    const frame = memberPage.frameLocator("iframe");
    await frame.getByRole("button", { name: "执行操作" }).click();
    await expect(frame.getByRole("button", { name: "已完成" })).toBeVisible();

    const adminPage = await superAdmin.newPage();
    await adminPage.goto(square);
    await adminPage.getByRole("button", { name: "删除模板 产品基础模板" }).click();
    await adminPage.getByRole("button", { name: "确认删除" }).click();
    await expect(adminPage.getByText("暂无模板")).toBeVisible();
    expect((await member.request.get(downloadPath)).status()).toBe(404);
    expect((await member.request.get(previewPath)).status()).toBe(404);
    expect((await member.request.get(contentPath)).status()).toBe(404);
  } finally {
    await member.close();
    await superAdmin.close();
  }
});

test("模板包可加载本地资源并下载 ZIP，拒绝缺少入口的包", async ({ page }) => {
  await login(page.request, "admin");
  const zip = new JSZip();
  zip.file("starter/preview.html", '<!doctype html><link rel="stylesheet" href="assets/theme.css"><p>等待加载</p><script type="module" src="assets/main.js"></script>');
  zip.file("starter/assets/main.js", 'const data = await fetch("./label.json").then((response) => response.json()); document.querySelector("p").textContent = data.label;');
  zip.file("starter/assets/theme.css", "p { color: rgb(1, 2, 3); }");
  zip.file("starter/label.json", '{"label":"模板已加载"}');
  zip.file("starter/assets/icon.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="green"/></svg>');
  const uploaded = await page.request.post(templates, { multipart: {
    name: "工作台",
    file: { name: "工作台.zip", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) },
  } });
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  const { template } = await uploaded.json();

  const invalid = new JSZip().file("readme.txt", "missing entry");
  const rejected = await page.request.post(templates, { multipart: {
    name: "无效模板",
    file: { name: "invalid.zip", mimeType: "application/zip", buffer: await invalid.generateAsync({ type: "nodebuffer" }) },
  } });
  expect(rejected.status()).toBe(400);

  await page.goto(square);
  await expect(page.getByText("无效模板")).toHaveCount(0);
  await page.getByRole("link", { name: "查看", exact: true }).click();
  const frame = page.frameLocator("iframe");
  const loaded = frame.getByText("模板已加载");
  await expect(loaded).toHaveCSS("color", "rgb(1, 2, 3)");
  expect(await frame.locator("html").evaluate(() => {
    try {
      return typeof window.parent.document.title !== "string";
    } catch {
      return true;
    }
  })).toBe(true);

  const downloaded = await page.request.get(`${templates}/${template.id}/download`);
  expect(downloaded.ok()).toBeTruthy();
  const downloadedZip = await JSZip.loadAsync(await downloaded.body());
  expect(await downloadedZip.file("assets/theme.css")?.async("string")).toBe("p { color: rgb(1, 2, 3); }");
  expect(downloadedZip.file("preview.html")).toBeTruthy();
  expect(downloadedZip.file("assets/icon.svg")).toBeTruthy();
});

test("RAR 和项目文件夹可以上传，下载时保留包内文件", async ({ page }) => {
  await login(page.request, "admin");
  const rar = await page.request.post(templates, { multipart: {
    file: { name: "示例.rar", mimeType: "application/vnd.rar", buffer: await readFile("tests/fixtures/rar-project.rar") },
  } });
  expect(rar.status(), await rar.text()).toBe(201);
  expect((await page.request.post(templates, { multipart: new FormData() })).status()).toBe(400);

  await page.goto(square);
  await page.getByRole("button", { name: "上传模板", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[webkitdirectory]").setInputFiles("tests/fixtures/rar-project");
  await dialog.getByLabel("模板名称").fill("文件夹模板");
  await dialog.getByRole("button", { name: "确认上传" }).click();
  const folderCard = page.getByRole("article").filter({ hasText: "文件夹模板" });
  await expect(folderCard).toContainText("项目文件夹");
  await expect(page.getByRole("article").first()).toContainText("文件夹模板");
  for (const card of [page.getByRole("article").filter({ hasText: "示例" }), folderCard]) {
    const downloadPath = (await card.getByRole("link", { name: "下载" }).getAttribute("href"))!;
    const downloaded = await page.request.get(downloadPath);
    const zip = await JSZip.loadAsync(await downloaded.body());
    expect(zip.file("index.html")).toBeTruthy();
    expect(zip.file("assets/theme.css")).toBeTruthy();
  }
});
