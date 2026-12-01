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
  await page.getByRole("button", { name: "新建链接文档" }).click();
  await page.getByLabel("文档标题").fill("外部方案");
  await page.getByLabel("文档链接").fill(url);
  await page.getByRole("button", { name: "创建文档" }).click();
  const link = page.getByRole("link", { name: url });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("heading", { name: "外部方案" })).toBeVisible();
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
  await page.getByLabel("上传 Markdown 文件").setInputFiles({ name: document.name, mimeType: "text/markdown", buffer: Buffer.from(markdown) });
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
