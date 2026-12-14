import { expect, test, type Page } from "@playwright/test";

const basePath = process.env.E2E_BASE_PATH ?? "";

async function login(page: Page, account: string) {
  const response = await page.request.post(`${basePath}/api/auth/login`, {
    data: { account, password: "Prototype@123" },
  });
  expect(response.ok()).toBeTruthy();
}

test("访客打开使用文档时进入登录页", async ({ page }) => {
  await page.goto(`${basePath}/guide`);
  expect(new URL(page.url()).pathname).toBe(`${basePath}/login`);
});

test("成员可在窄屏从顶栏打开图文指南并查看原图", async ({ page }) => {
  await login(page, "product01");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${basePath}/projects`);

  const guideLink = page.getByRole("link", { name: "使用文档", exact: true });
  await expect(guideLink).toBeInViewport();
  await expect(guideLink.getByText("使用文档")).toBeHidden();
  await guideLink.click();
  await expect(page.getByRole("heading", { name: "使用文档", level: 1 })).toBeVisible();
  await expect(guideLink).toHaveAttribute("aria-current", "page");

  const contents = page.getByRole("navigation", { name: "文档目录" });
  await expect(contents.getByRole("link", { name: "管理员速查" })).toHaveCount(0);
  await page.getByRole("link", { name: /给原型留反馈/ }).click();
  await expect(page.getByRole("heading", { name: "在原型上留下反馈" })).toBeInViewport();
  await contents.getByRole("link", { name: "管理项目文档" }).click();
  expect(new URL(page.url()).hash).toBe("#project-documents");
  await expect(page.getByRole("heading", { name: "管理项目文档" })).toBeInViewport();

  const firstScreenshot = page.getByRole("img", { name: /部门原型列表/ });
  await firstScreenshot.scrollIntoViewIfNeeded();
  await expect.poll(() => firstScreenshot.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "查看原图 · 在部门原型中搜索和筛选" }).click();
  const original = await popup;
  await original.waitForLoadState();
  expect(new URL(original.url()).pathname).toBe(`${basePath}/guide-images/find-prototypes.png`);
  await expect(original.locator("img")).toHaveJSProperty("complete", true);
  await original.close();

  await contents.getByRole("link", { name: "跨部门协作授权" }).click();
  expect(new URL(page.url()).hash).toBe("#cross-department-access");
  const accessGuide = page.getByRole("region", { name: "跨部门协作授权" });
  await expect(accessGuide.getByRole("heading", { name: "跨部门协作授权" })).toBeInViewport();
  await expect(accessGuide.getByRole("link", { name: "部门原型", exact: true })).toHaveAttribute("href", `${basePath}/admin/projects`);
  await expect(accessGuide.getByRole("link", { name: "站内信", exact: true })).toHaveAttribute("href", `${basePath}/notifications`);
  const accessImages = accessGuide.getByRole("img");
  await expect(accessImages).toHaveCount(3);
  for (const screenshot of await accessImages.all()) {
    await screenshot.scrollIntoViewIfNeeded();
    await expect.poll(() => screenshot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }

  const overflow = await page.evaluate(() => {
    const content = document.querySelector(".content-scroll");
    return content ? content.scrollWidth - content.clientWidth : Infinity;
  });
  expect(overflow).toBeLessThanOrEqual(1);
});

test("管理员速查按角色展示配置入口", async ({ page, browser }) => {
  await login(page, "designer01");
  await page.goto(`${basePath}/projects`);
  const guideLink = page.getByRole("link", { name: "使用文档", exact: true });
  await expect(guideLink.getByText("使用文档")).toBeVisible();
  await guideLink.click();
  const adminGuide = page.getByRole("region", { name: "管理员速查" });
  await expect(adminGuide.getByRole("link", { name: "部门人员", exact: true })).toBeVisible();
  await expect(adminGuide.getByRole("link", { name: "钉钉配置" })).toHaveCount(0);

  const superAdmin = await browser.newPage();
  try {
    await login(superAdmin, "admin");
    await superAdmin.goto(`${basePath}/guide`);
    const superAdminGuide = superAdmin.getByRole("region", { name: "管理员速查" });
    await expect(superAdminGuide.getByRole("link", { name: "钉钉配置" })).toHaveAttribute("href", `${basePath}/admin/system-settings?tab=dingtalk`);
  } finally {
    await superAdmin.close();
  }
});
