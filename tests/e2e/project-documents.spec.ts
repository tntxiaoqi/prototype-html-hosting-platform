import { expect, test } from "@playwright/test";

test("在线创建空白 Markdown、插入图片并创建外部链接", async ({ page, context }) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVo0AAAAASUVORK5CYII=", "base64");
  const endpoint = "/projects/project-1/documents";
  await page.request.post("/api/test/reset");
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  await page.goto(endpoint);
  await page.getByRole("button", { name: "新建 Markdown" }).click();
  await page.getByLabel("Markdown 文件名").fill("在线新建");
  await expect(page.getByRole("textbox", { name: "Markdown 正文" })).toHaveValue("");
  await page.getByRole("button", { name: "创建文档" }).click();
  await expect(page.getByRole("heading", { name: "在线新建.md" })).toBeVisible();
  await expect(page.getByText("此版本正文为空。")).toBeVisible();

  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 正文" });
  await editor.fill("前\n\n后");
  await editor.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(2, 2));
  await page.getByLabel("选取图片").setInputFiles({ name: "截图.png", mimeType: "image/png", buffer: png });
  await expect(editor).toHaveValue(/^前\n!\[截图\]\(\/api\/projects\/project-1\/documents\/images\/[^)]+\)\n后$/);
  await expect(page.getByRole("img", { name: "截图" })).toHaveAttribute("referrerpolicy", "no-referrer");
  await editor.evaluate((element: HTMLTextAreaElement, bytes) => {
    element.setSelectionRange(element.value.length, element.value.length);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([new Uint8Array(bytes)], "粘贴.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  }, Array.from(png));
  await expect(editor).toHaveValue(/!\[粘贴\]/);
  await page.getByRole("button", { name: "保存为新版本" }).click();
  await expect(page.getByText("已保存 V2。")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("img", { name: "截图" })).toHaveJSProperty("naturalWidth", 1);
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await editor.fill("第三版");
  await page.getByRole("button", { name: "保存为新版本" }).click();
  await expect(page.getByText("已保存 V3。")).toBeVisible();
  await page.getByRole("button", { name: "版本历史" }).click();
  await page.getByRole("button", { name: "查看 V2" }).click();
  await expect(page.getByRole("img", { name: "粘贴" })).toHaveJSProperty("naturalWidth", 1);

  const url = "https://example.com/external-document";
  await context.route(url, (route) => route.fulfill({ body: "external document" }));
  const creationButtons = page.getByRole("button", { name: /^(新建 Markdown|新建链接文档|上传)$/ });
  await expect(creationButtons).toHaveText(["新建 Markdown", "新建链接文档", "上传"]);
  await page.getByRole("button", { name: "新建链接文档" }).click();
  await expect(page.getByLabel("文档描述")).toHaveAttribute("rows", "6");
  await page.getByLabel("文档标题").fill("外部方案");
  await page.getByLabel("文档描述").fill("供评审使用的外部方案");
  await page.getByLabel("文档链接").fill(url);
  await page.getByRole("button", { name: "创建文档" }).click();
  const link = page.getByRole("link", { name: url });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("heading", { name: "外部方案" })).toBeVisible();
  await expect(page.getByText("供评审使用的外部方案")).toBeVisible();
  const originalUrl = page.url();
  const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(popup).toHaveURL(url);
  await expect(page).toHaveURL(originalUrl);
});

test("长文档可以滚动读到末尾", async ({ page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  const endpoint = "/projects/project-1/documents";
  const paragraphs = Array.from({ length: 70 }, (_, index) => `第 ${index + 1} 段正文。`);
  const response = await page.request.post(`/api${endpoint}`, {
    data: { name: "长文档.md", markdown: ["# 文档开头", ...paragraphs, "## 文档末尾"].join("\n\n") },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const { id } = await response.json();

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(`${endpoint}?document=${id}`);
    const title = page.getByRole("heading", { name: "文档开头", exact: true });
    const end = page.getByRole("heading", { name: "文档末尾", exact: true });
    await expect(title).toBeInViewport();
    await expect(end).not.toBeInViewport();
    await title.hover();
    await page.mouse.wheel(0, 10_000);
    await expect(end).toBeInViewport();
    await end.hover();
    await page.mouse.wheel(0, -10_000);
    await expect(title).toBeInViewport();
  }
});

test("侧边栏按文档类型筛选，切换文档时保护草稿", async ({ page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  const endpoint = "/projects/project-1/documents";
  for (const [name, kind] of [["验收.md", "test"], ["说明.md", "technical"], ["需求.md", "product"]]) {
    const response = await page.request.post(`/api${endpoint}`, { data: { name, kind, markdown: `# ${name}` } });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  const product = (await (await page.request.get(`/api${endpoint}`)).json()).documents.find(({ name }: { name: string }) => name === "需求.md");
  await page.goto(`${endpoint}?document=${product.id}`);

  const sidebar = page.getByRole("navigation", { name: "文档列表" });
  const group = sidebar.getByRole("group", { name: "按文档类型筛选" });
  const file = (name: string) => sidebar.getByRole("button", { name: new RegExp(`^${name}`) });
  const filter = (name: string) => group.getByRole("button", { name, exact: true });
  await expect(filter("全部")).toHaveAttribute("aria-pressed", "true");
  await expect(group.getByRole("button")).toHaveText(["全部", "产品文档", "技术文档", "交互文档", "测试文档", "其他"]);
  await expect(file("验收.md")).toBeVisible();
  await expect(file("需求.md")).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const markdown = page.getByRole("textbox", { name: "Markdown 正文" });
  await markdown.fill("# 未保存草稿");
  await filter("产品文档").press("Enter");
  await expect(file("说明.md")).toHaveCount(0);
  await expect(markdown).toHaveValue("# 未保存草稿");
  page.once("dialog", (dialog) => dialog.dismiss());
  await filter("技术文档").click();
  await expect(filter("产品文档")).toHaveAttribute("aria-pressed", "true");
  await expect(markdown).toHaveValue("# 未保存草稿");
  page.once("dialog", (dialog) => dialog.accept());
  await filter("技术文档").click();
  await expect(file("说明.md")).toHaveAttribute("aria-current", "true");
  await expect(markdown).toHaveCount(0);
  await expect(page).toHaveURL(/\?document=/);
  await filter("其他").click();
  await expect(sidebar.getByText("此类型暂无文档")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${endpoint}$`));
  await filter("全部").click();
  await expect(file("验收.md")).toBeVisible();
  await expect(file("说明.md")).toBeVisible();
  await expect(file("需求.md")).toBeVisible();
});

test("a same-name Markdown upload waits for an explicit version save and keeps a stale draft", async ({ page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();

  const document = {
    id: "44c490a7-114d-4d59-b2e9-2a8896af12cd",
    name: "规格.md",
    format: "markdown",
    kind: "product",
    tags: ["入门"],
    version: 2,
    editedBy: "产品经理",
    editedAt: "2026-11-20T01:00:00.000Z",
    canDelete: true,
    following: false,
  };
  let saveAttempts = 0;
  await page.route("**/api/projects/project-1/documents", async (route) => {
    expect(route.request().method()).toBe("GET");
    await route.fulfill({ json: { documents: [document], projectName: "客户协作工作台", canEdit: true, tags: document.tags } });
  });
  await page.route(`**/api/projects/project-1/documents/${document.id}`, async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      const version = saveAttempts === 0 ? 2 : 3;
      await route.fulfill({ json: { ...document, version, currentVersion: version, projectId: "project-1", markdown: saveAttempts === 0 ? "# 现有规格" : "# 服务器规格", versions: [{ ...document, version }] } });
      return;
    }
    expect(method).toBe("PATCH");
    expect(route.request().postDataJSON()).toMatchObject({ name: document.name, expectedVersion: saveAttempts === 0 ? 2 : 3 });
    expect(route.request().postDataJSON()).not.toHaveProperty("tags");
    saveAttempts += 1;
    if (saveAttempts === 2) {
      await route.fulfill({ json: { ...document, version: 4, currentVersion: 4, projectId: "project-1", markdown: route.request().postDataJSON().markdown, versions: [{ ...document, version: 4 }] } });
      return;
    }
    await route.fulfill({ status: 409, json: { code: "DOCUMENT_CONFLICT", currentVersion: 3, documentId: document.id, message: "文档已更新到 V3" } });
  });

  await page.goto("/projects/project-1/documents");
  await expect(page.getByRole("heading", { name: "现有规格" })).toBeVisible();
  await expect(page.getByText("入门", { exact: true })).toHaveCount(0);
  const markdown = '# 新规格\n\n<iframe src="about:blank" title="嵌入页"></iframe>\n\n[链接](javascript:alert%281%29)';
  await page.getByLabel("上传文档文件").setInputFiles({ name: document.name, mimeType: "text/markdown", buffer: Buffer.from(markdown) });
  await expect(page.getByRole("heading", { name: "新规格" })).toBeVisible();
  await expect(page.getByText("文档标签", { exact: true })).toHaveCount(0);
  await expect(page.locator("iframe[title='嵌入页']")).toHaveCount(0);
  await expect(page.getByText("链接", { exact: true })).not.toHaveAttribute("href", /^javascript:/i);
  expect(saveAttempts).toBe(0);

  await page.getByRole("button", { name: "保存为新版本" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("规格.md");
  expect(saveAttempts).toBe(0);
  await page.getByRole("button", { name: "替换并保存" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "草稿已保留" })).toContainText("V3");
  await expect(page.getByRole("textbox", { name: "Markdown 正文" })).toHaveValue(markdown);
  expect(saveAttempts).toBe(1);
  await page.getByRole("button", { name: "查看最新版本" }).click();
  await expect(page.getByText("# 服务器规格", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "以此版本为保存基准" }).click();
  await expect(page.getByRole("textbox", { name: "Markdown 正文" })).toHaveValue(markdown);
  await page.getByRole("button", { name: "保存为新版本" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("V3");
  await page.getByRole("button", { name: "替换并保存" }).click();
  await expect(page.getByText("已保存 V4。", { exact: true })).toBeVisible();
  expect(saveAttempts).toBe(2);
});

test("上传 HTML 和图片并按原格式预览", async ({ page }) => {
  await page.request.post("/api/test/reset");
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  await page.goto("/projects/project-1/documents");
  await expect(page.getByRole("button", { name: "上传", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "支持的上传格式" }).press("Enter");
  await expect(page.getByText(/\.htm.*1 MiB/)).toBeVisible();
  const file = page.getByLabel("上传文档文件");
  await file.setInputFiles({
    name: "排版.html", mimeType: "text/html",
    buffer: Buffer.from('<h1 style="color: red">HTML 文档</h1><script>document.querySelector("h1").textContent="改写"</script>'),
  });
  const preview = page.frameLocator('iframe[title="HTML 文档预览"]');
  await expect(preview.getByRole("heading", { name: "HTML 文档" })).toHaveCSS("color", "rgb(255, 0, 0)");
  await page.getByRole("button", { name: "上传文档", exact: true }).click();
  await expect(page.getByText("已保存 V1。")).toBeVisible();
  await expect(preview.getByRole("heading", { name: "HTML 文档" })).toBeVisible();
  await file.setInputFiles({ name: "截图.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
  await expect(page.getByRole("alert").filter({ hasText: "PNG" })).toBeVisible();
  await page.getByLabel("添加文档图片").setInputFiles({
    name: "截图.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVo0AAAAASUVORK5CYII=", "base64"),
  });
  await page.getByRole("button", { name: "移除第 1 张图片" }).click();
  await expect(page.getByRole("img", { name: "截图.png" })).toHaveJSProperty("naturalWidth", 1);
  await page.getByRole("button", { name: "上传文档", exact: true }).click();
  await expect(page.getByText("已保存 V1。")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("img", { name: "截图.png" })).toHaveJSProperty("naturalWidth", 1);
  await file.setInputFiles({
    name: "oversize.html", mimeType: "text/html", buffer: Buffer.alloc(1024 * 1024 + 1, " "),
  });
  await expect(page.getByRole("alert").filter({ hasText: "1 MiB" })).toBeVisible();
});

test("多图上传保留失败草稿并按编辑后的顺序保存和分享", async ({ page, browser }) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVo0AAAAASUVORK5CYII=", "base64");
  await page.request.post("/api/test/reset");
  expect((await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  await page.goto("/projects/project-1/documents");
  const upload = page.getByLabel("上传文档文件");
  await expect(upload).toHaveAttribute("multiple", "");
  await page.setViewportSize({ width: 390, height: 760 });
  let uploads = 0;
  await page.route("**/documents/images", async (route) => {
    if (++uploads === 2) await route.fulfill({ status: 503, json: { message: "图片上传失败，请重试。" } });
    else await route.continue();
  });
  await upload.setInputFiles(["一.png", "二.png"].map((name) => ({ name, mimeType: "image/png", buffer: png })));
  await page.getByLabel("文档名称").fill("两张设计图");
  await page.getByLabel("文档描述").fill("走查截图");
  await expect(page.getByRole("button", { name: "上传文档", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "重试上传 二.png" }).click();
  await page.getByRole("button", { name: "前移第 2 张图片" }).click();
  await page.getByRole("button", { name: "上传文档", exact: true }).click();
  const images = page.getByRole("img", { name: /^两张设计图/ });
  await expect(images).toHaveCount(2);
  const savedOrder = (await images.evaluateAll((items) => items.map((node) => node.getAttribute("src")!.split("/").at(-1))));
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await page.getByRole("button", { name: "前移第 2 张图片" }).click();
  await page.getByLabel("文档描述").fill("更新后的描述");
  await page.getByRole("button", { name: "保存为新版本" }).click();
  await expect(page.getByText("已保存 V2。")).toBeVisible();
  expect(await images.evaluateAll((items) => items.map((node) => node.getAttribute("src")!.split("/").at(-1)))).toEqual(savedOrder.toReversed());
  await page.getByRole("button", { name: "版本历史" }).click();
  await page.getByRole("button", { name: "查看 V1" }).click();
  await expect(page.getByText("走查截图")).toBeVisible();
  await page.getByRole("button", { name: "返回当前版本" }).click();
  await page.getByRole("button", { name: "分享", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "分享设置" });
  await dialog.getByRole("switch", { name: "开启分享" }).click();
  await dialog.getByRole("button", { name: "保存分享设置" }).click();
  const shareUrl = await dialog.getByRole("link", { name: "打开分享链接" }).getAttribute("href");
  const guest = await browser.newPage();
  try {
    await guest.goto(shareUrl!);
    await expect(guest.getByText("更新后的描述")).toBeVisible();
    await expect(guest.getByRole("img", { name: /^两张设计图/ })).toHaveCount(2);
  } finally {
    await guest.close();
  }
});

test("文档分享只读，密码、当前版本和关闭状态同时约束图片", async ({ page, browser }) => {
  const basePath = process.env.E2E_BASE_PATH ?? "";
  await page.request.post(basePath + "/api/test/reset");
  expect((await page.request.post(basePath + "/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  })).ok()).toBeTruthy();
  const endpoint = basePath + "/api/projects/project-1/documents";
  const imageResponse = await page.request.post(endpoint + "/images", { multipart: { file: {
    name: "shared.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVo0AAAAASUVORK5CYII=", "base64"),
  } } });
  const { url: imagePath } = await imageResponse.json();
  const markdown = "![共享截图](" + imagePath + ")";
  const { id } = await (await page.request.post(endpoint, { data: { name: "外部评审.md", markdown } })).json();
  await page.goto(basePath + "/projects/project-1/documents?document=" + id);
  await page.getByRole("button", { name: "分享", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "分享设置" });
  await dialog.getByRole("switch", { name: "开启分享" }).click();
  await dialog.getByLabel("访问密码").fill("review-123");
  await dialog.getByRole("button", { name: "保存分享设置" }).click();
  const shareUrl = await dialog.getByRole("link", { name: "打开分享链接" }).getAttribute("href");
  expect(new URL(shareUrl!).pathname).toMatch(new RegExp("^" + basePath + "/share/documents/"));

  const guest = await browser.newPage();
  try {
    await guest.goto(shareUrl!);
    await expect(guest.getByRole("heading", { name: "访问受保护的文档" })).toBeVisible();
    const assetUrl = new URL("images/" + imagePath.split("/").at(-1), shareUrl!).href;
    expect((await guest.request.get(assetUrl)).status()).toBe(404);
    await guest.getByLabel("访问密码").fill("wrong");
    await guest.getByRole("button", { name: "查看文档" }).click();
    await expect(guest.getByRole("alert")).toContainText("访问密码错误");
    await guest.getByLabel("访问密码").fill("review-123");
    await guest.getByRole("button", { name: "查看文档" }).click();
    await expect(guest.getByRole("img", { name: "共享截图" })).toHaveJSProperty("naturalWidth", 1);
    await expect(guest.getByRole("button", { name: "编辑" })).toHaveCount(0);
    expect((await guest.request.patch(endpoint + "/" + id, { data: { markdown: "guest edit", expectedVersion: 1 } })).status()).toBe(401);
    expect((await page.request.patch(endpoint + "/" + id, {
      data: { markdown: "## 最新版本", expectedVersion: 1 },
    })).ok()).toBeTruthy();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "最新版本" })).toBeVisible();
    expect((await guest.request.get(assetUrl)).status()).toBe(404);
    expect((await page.request.patch(endpoint + "/" + id + "/share", {
      data: { enabled: true, password: "changed-123" },
    })).ok()).toBeTruthy();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "访问受保护的文档" })).toBeVisible();
    await dialog.getByRole("switch", { name: "开启分享" }).click();
    await dialog.getByRole("button", { name: "保存分享设置" }).click();
    await expect(dialog.getByText("分享已关闭")).toBeVisible();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "分享已关闭" })).toBeVisible();
    expect((await page.request.patch(endpoint + "/" + id + "/share", {
      data: { enabled: true, expiresAt: new Date(Date.now() + 5000).toISOString() },
    })).ok()).toBeTruthy();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: "最新版本" })).toBeVisible();
    await expect.poll(async () => {
      await guest.reload();
      return guest.getByRole("heading", { name: "分享已过期" }).count();
    }, { timeout: 10_000 }).toBe(1);
    expect((await page.request.delete(endpoint + "/" + id)).ok()).toBeTruthy();
    expect((await guest.reload())?.status()).toBe(404);
  } finally {
    await guest.close();
  }
});
