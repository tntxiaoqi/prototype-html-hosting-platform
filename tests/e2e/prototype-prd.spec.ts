import { expect, test, type APIRequestContext } from "@playwright/test";

const prefix = process.env.E2E_BASE_PATH ?? "";
const path = (value: string) => prefix + value;
const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7ioAAAAASUVORK5CYII=";

async function login(request: APIRequestContext, account: string) {
  const response = await request.post(path("/api/auth/login"), {
    data: { account, password: "Prototype@123" },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

function source(markdown: string) {
  const embedded = JSON.stringify({ markdown }).replaceAll("<", "\\u003c");
  return {
    name: "index.html", mimeType: "text/html",
    buffer: Buffer.from(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body>
      <aside id="prd-panel"><button id="prd-edit">编辑快照</button><p>上传时 PRD</p></aside>
      <main id="prototype-root" data-prototype-scope="product"><h1>采购流程</h1><output id="page"></output></main>
      <script type="application/json" id="source-prd">${embedded}</script>
      <script>
        window.addEventListener("hashchange", () => { document.getElementById("page").textContent = location.hash; });
        if (window.parent !== window) {
          window.parent.postMessage({ type: "prototype-prd-save", markdown: "伪造修改" }, "*");
        }
      </script></body></html>`),
  };
}

test("团队原型只读复制最新版 PRD，可调分栏，外部分享保留上传快照", async ({ page, browser, baseURL }) => {
  test.setTimeout(75_000);
  expect((await page.request.post(path("/api/test/reset"))).ok()).toBeTruthy();
  await login(page.request, "product01");
  const uploaded = await page.request.post(path("/api/projects"), {
    multipart: {
      name: "只读 PRD 的工作台",
      file: source("# 上传时 PRD\n\n[创建申请](#page=new-request)\n\n![模板截图](data:image/png;base64," + pixel + ")"),
    },
  });
  expect(uploaded.ok(), await uploaded.text()).toBeTruthy();
  const { project } = await uploaded.json();
  const api = path(`/api/projects/${project.id}`);
  const review = path(`/projects/${project.id}/review`);
  const other = await browser.newContext({ baseURL });
  const guest = await browser.newContext({ baseURL });
  try {
    await login(other.request, "admin");
    await page.goto(path(`/project/${project.publicCode}/`));
    expect(new URL(page.url()).pathname).toBe(review);
    const panel = page.getByRole("complementary", { name: "项目 PRD" });
    const frame = page.frameLocator("#prototype-team-preview");
    await expect(panel.getByRole("heading", { name: "上传时 PRD" })).toBeVisible();
    await expect(panel.getByRole("img", { name: "模板截图" })).toHaveJSProperty("naturalWidth", 1);
    await expect(frame.getByRole("button", { name: "编辑快照" })).toBeHidden();
    await panel.getByRole("link", { name: "创建申请" }).click();
    await expect(frame.locator("#page")).toHaveText("#page=new-request");
    expect((await (await page.request.get(api + "/documents")).json()).documents).toHaveLength(0);

    await expect(panel.getByRole("button", { name: /编辑 PRD|保存 PRD|导入 Markdown/ })).toHaveCount(0);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async () => { throw new Error("Clipboard unavailable"); } },
      });
      Object.defineProperty(document, "execCommand", { value: () => false });
    });
    await panel.getByRole("button", { name: "复制 Markdown" }).click();
    const copied = panel.getByRole("textbox", { name: "Markdown 源文" });
    await expect(copied).toHaveValue(/# 上传时 PRD[\s\S]*?#page=new-request[\s\S]*?data:image\/png;base64,/);

    const separator = page.getByRole("separator", { name: "调整原型与 PRD 宽度" });
    const before = (await panel.boundingBox())!.width;
    const handle = (await separator.boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 50);
    await page.mouse.down();
    await page.mouse.move(handle.x - 100, handle.y + 50, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await panel.boundingBox())!.width).toBeGreaterThan(before + 50);
    const pointerWidth = (await panel.boundingBox())!.width;
    await separator.press("ArrowRight");
    await expect.poll(async () => (await panel.boundingBox())!.width).toBeLessThan(pointerWidth);
    const resized = (await panel.boundingBox())!.width;
    await panel.getByRole("button", { name: "收起 PRD" }).click();
    await expect(panel).toBeHidden();
    await page.getByRole("button", { name: "打开 PRD" }).click();
    await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(resized, 0);
    await expect(frame.locator("#page")).toHaveText("#page=new-request");

    const imageResponse = await page.request.post(api + "/documents/images", {
      multipart: { file: { name: "线上截图.png", mimeType: "image/png", buffer: Buffer.from(pixel, "base64") } },
    });
    expect(imageResponse.ok(), await imageResponse.text()).toBeTruthy();
    const { url: imageUrl } = await imageResponse.json();
    const created = await page.request.post(api + "/documents", {
      data: { name: "prd.md", format: "markdown", kind: "product", markdown: "# 项目文档中的 PRD" },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    const saved = await created.json();
    const published = await page.request.patch(api + "/documents/" + saved.id, {
      data: { markdown: "# 最新发布的 PRD\n\n![线上截图](" + imageUrl + ")", expectedVersion: 1 },
    });
    expect(published.ok(), await published.text()).toBeTruthy();
    const detail = await published.json();
    expect(detail.versions.map(({ version }: { version: number }) => version)).toEqual([2, 1]);

    const second = await other.newPage();
    await second.goto(review);
    const secondPanel = second.getByRole("complementary", { name: "项目 PRD" });
    await expect(secondPanel.getByRole("heading", { name: "最新发布的 PRD" })).toBeVisible();
    await expect(secondPanel.getByRole("img", { name: "线上截图" })).toHaveJSProperty("naturalWidth", 1);
    await second.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async () => { throw new Error("Clipboard unavailable"); } },
      });
      Object.defineProperty(document, "execCommand", { value: () => false });
    });
    await secondPanel.getByRole("button", { name: "复制 Markdown" }).click();
    await expect(secondPanel.getByRole("textbox", { name: "Markdown 源文" })).toHaveValue(/!\[线上截图\]\(data:image\/png;base64,/);

    const updated = await page.request.post(api + "/file", { multipart: { file: source("# 新上传的快照") } });
    expect(updated.ok(), await updated.text()).toBeTruthy();
    await second.reload();
    await expect(secondPanel.getByRole("heading", { name: "最新发布的 PRD" })).toBeVisible();
    const history = await other.newPage();
    await history.goto(path("/version-viewer/" + project.id + "/1/"));
    await expect(history.getByText("上传时 PRD")).toBeVisible();
    await expect(history.getByRole("button", { name: "编辑快照" })).toBeHidden();
    expect(await history.locator("#source-prd").textContent()).toContain("#page=new-request");
    await expect(history.locator('meta[name="prototype-prd-readonly"]')).toHaveAttribute("content", "1");
    await history.close();
    await second.setViewportSize({ width: 420, height: 800 });
    await second.getByRole("button", { name: "原型", exact: true }).click();
    await expect(second.frameLocator("#prototype-team-preview").getByRole("heading", { name: "采购流程" })).toBeVisible();
    await second.getByRole("button", { name: "PRD", exact: true }).click();
    await expect(secondPanel.getByRole("heading", { name: "最新发布的 PRD" })).toBeVisible();

    expect((await page.request.patch(api, { data: { shareEnabled: true } })).ok()).toBeTruthy();
    const previewPort = process.env.E2E_REVIEW_VIEWER_PORT;
    const share = path(`/share/${project.shareCode}/`);
    const external = await guest.newPage();
    await external.goto(previewPort ? `http://127.0.0.1:${previewPort}` + share : share);
    await expect(external.getByText("上传时 PRD")).toBeVisible();
    expect(await external.locator("#source-prd").textContent()).toContain("# 新上传的快照");
    await expect(external.getByRole("button", { name: "编辑快照" })).toBeHidden();
    expect((await guest.request.patch(api + "/documents/" + saved.id, {
      data: { markdown: "外部修改", expectedVersion: 2 },
    })).status()).toBe(401);
    await login(guest.request, "data01");
    expect((await guest.request.patch(api + "/documents/" + saved.id, {
      data: { markdown: "未授权修改", expectedVersion: 2 },
    })).status()).toBe(404);
  } finally {
    await guest.close();
    await other.close();
  }
});

test("模板广场的旧采购包以只读模式预览，下载仍提供原包", async ({ page }) => {
  expect((await page.request.post(path("/api/test/reset"))).ok()).toBeTruthy();
  await login(page.request, "admin");
  const file = source("# 模板 PRD");
  const uploaded = await page.request.post(path("/api/templates"), {
    multipart: { name: "只读模板预览", file },
  });
  expect(uploaded.ok(), await uploaded.text()).toBeTruthy();
  const { template } = await uploaded.json();
  await page.goto(path("/templates/" + template.id + "/preview"));
  const frame = page.frameLocator("iframe");
  await expect(frame.getByText("上传时 PRD")).toBeVisible();
  await expect(frame.getByRole("button", { name: "编辑快照" })).toBeHidden();
  await expect(frame.locator('meta[name="prototype-prd-readonly"]')).toHaveAttribute("content", "1");
  const original = await page.request.get(path("/api/templates/" + template.id + "/download"));
  expect(original.ok()).toBeTruthy();
  expect(await original.body()).toEqual(file.buffer);
});
