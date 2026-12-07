import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";

const toolbar = "prototype-annotation-toolbar";
const fixture = `<!doctype html>
<html lang="zh-CN"><head><title>标注回归原型</title><link rel="stylesheet" href="style.css"></head>
<body>
  <main><h1>审批工作台</h1><a href="details.html">打开明细</a>
  <button type="button" id="open" onclick="document.querySelector('dialog').showModal()">打开弹窗</button>
  <dialog><label>备注 <input value=""></label><button type="button" id="approval"
    onclick="document.querySelector('output').textContent='已提交'">提交审批</button><output>等待提交</output></dialog>
  <div id="region" style="width:250px;height:90px;background:#ddeeff">审批区</div>
  <iframe id="mainFrame" title="Axure 内页" src="details.html"></iframe>
  </main>
</body></html>`;
const detail = `<!doctype html><html><body><button type="button" id="inner-approval"
  onclick="document.querySelector('output').textContent='内页已提交'">内页提交</button><output>内页等待</output>
  <div style="height:600px"></div></body></html>`;

async function openFixture(page: Page) {
  await page.request.post("/api/test/reset");
  const login = await page.request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  });
  expect(login.ok()).toBe(true);
  const zip = new JSZip();
  zip.file("index.html", fixture);
  zip.file("details.html", detail);
  zip.file("style.css", "body{margin:0} main{padding:16px} iframe{width:480px;height:260px}");
  const response = await page.request.post("/api/projects", {
    multipart: {
      name: "标注回归",
      file: {
        name: "annotation.zip",
        mimeType: "application/zip",
        buffer: await zip.generateAsync({ type: "nodebuffer" }),
      },
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { project } = await response.json();
  const url = `/project/${project.publicCode}/`;
  await page.goto(url);
  return { url, project };
}

test("收起时可以操作原型，在弹窗里标注不会触发提交", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openFixture(page);
  const overlay = page.locator(toolbar);
  await expect(overlay.getByRole("button", { name: "展开标注工具" })).toBeVisible();
  await page.getByRole("button", { name: "打开弹窗" }).click();
  await page.getByRole("textbox", { name: "备注" }).fill("保留输入");
  await overlay.getByRole("button", { name: "展开标注工具" }).click();
  await page.getByRole("button", { name: "提交审批" }).click();
  await expect(page.locator("dialog output")).toHaveText("等待提交");
  await overlay.getByRole("textbox", { name: "修改意见" }).fill("提交后禁用按钮，防止重复提交");
  await overlay.getByRole("button", { name: "添加" }).click();
  await expect(overlay.getByRole("button", { name: "标注 1" })).toBeVisible();
  await overlay.getByRole("button", { name: "复制全部" }).click();
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown).toContain("提交后禁用按钮，防止重复提交");
  expect(markdown).toContain("#approval");
  expect(markdown).toContain("V1");

  await overlay.getByRole("button", { name: "收起标注工具" }).click();
  await expect(page.getByRole("textbox", { name: "备注" })).toHaveValue("保留输入");
  await page.getByRole("button", { name: "提交审批" }).click();
  await expect(page.locator("dialog output")).toHaveText("已提交");
});

test("框选、本地内嵌页及彻底关闭均保留原型的浏览流程", async ({ page }) => {
  await openFixture(page);
  const overlay = page.locator(toolbar);
  const inner = page.frameLocator("#mainFrame");
  await overlay.getByRole("button", { name: "展开标注工具" }).click();
  const rectangle = (await page.locator("#region").boundingBox())!;
  await page.mouse.move(rectangle.x + 20, rectangle.y + 24);
  await page.mouse.down();
  await page.mouse.move(rectangle.x + 100, rectangle.y + 60, { steps: 6 });
  await page.mouse.up();
  await expect(overlay.getByRole("heading", { name: "区域标注 #1" })).toBeVisible();
  await overlay.getByRole("button", { name: "取消" }).click();
  await inner.getByRole("button", { name: "内页提交" }).click();
  await expect(inner.locator("output")).toHaveText("内页等待");
  await overlay.getByRole("textbox", { name: "修改意见" }).fill("内页反馈");
  await overlay.getByRole("button", { name: "添加" }).click();
  const pin = overlay.getByRole("button", { name: "标注 1" });
  await expect(pin).toBeVisible();
  await inner.locator("body").evaluate((body) => body.ownerDocument.defaultView?.scrollTo(0, 100));
  await expect(pin).toBeHidden();
  await inner.locator("body").evaluate((body) => body.ownerDocument.defaultView?.scrollTo(0, 0));
  await expect(pin).toBeVisible();
  await overlay.getByRole("button", { name: "标注设置" }).click();
  await overlay.getByRole("button", { name: "关闭标注工具", exact: true }).click();
  await expect(overlay.getByRole("button", { name: "恢复标注工具" })).toBeVisible();
  await inner.getByRole("button", { name: "内页提交" }).click();
  await expect(inner.locator("output")).toHaveText("内页已提交");
  await page.reload();
  await expect(overlay.getByRole("button", { name: "展开标注工具" })).toBeVisible();
  await page.getByRole("link", { name: "打开明细" }).click();
  await expect(page.getByRole("button", { name: "内页提交" })).toBeVisible();
  await expect(overlay.getByRole("button", { name: "展开标注工具" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "审批工作台" })).toBeVisible();
});

test("旧版记住的关闭状态失效，临时关闭可以直接恢复", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("prototype.annotation.hidden", "true"));
  await openFixture(page);
  const layer = page.locator(toolbar);
  await layer.getByRole("button", { name: "展开标注工具" }).click();
  await layer.getByRole("button", { name: "标注设置" }).click();
  await layer.getByRole("button", { name: "关闭标注工具", exact: true }).click();
  await layer.getByRole("button", { name: "恢复标注工具" }).click();
  await expect(layer.getByRole("button", { name: "收起标注工具" })).toBeVisible();
});

test("三类入口仅在授权后的 HTML 查看响应挂载，截图与非 HTML 资源保留原响应", async ({ page, browser }) => {
  const { url, project } = await openFixture(page);
  const capture = await page.request.get(url, { headers: { "x-prototype-preview-capture": "1" } });
  expect(await capture.text()).not.toContain("annotation-toolbar.js");
  const style = await page.request.get(`${url}style.css`);
  expect(await style.text()).toBe("body{margin:0} main{padding:16px} iframe{width:480px;height:260px}");
  const history = `/version-viewer/${project.id}/1/`;
  for (const route of [url, `${url}details.html`, history, `${history}details.html`]) {
    const response = await page.request.get(route);
    expect(await response.text(), route).toContain("annotation-toolbar.js");
  }

  const update = await page.request.patch(`/api/projects/${project.id}`, {
    data: { shareEnabled: true, sharePassword: "annotations-test" },
  });
  expect(update.ok(), await update.text()).toBe(true);
  const visitor = await browser.newContext();
  try {
    const shared = await visitor.newPage();
    await shared.goto(`/share/${project.shareCode}/`);
    await expect(shared.locator(toolbar)).toHaveCount(0);
    await shared.getByLabel("访问密码").fill("annotations-test");
    await shared.getByRole("button", { name: "访问原型" }).click();
    await expect(shared.locator(toolbar).getByRole("button", { name: "展开标注工具" })).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("工具收起与资源加载失败时，原型主体保持原有视觉和操作", async ({ page }) => {
  const { url } = await openFixture(page);
  const overlay = page.locator(toolbar);
  await expect(overlay.getByRole("button", { name: "展开标注工具" })).toBeVisible();
  const launcher = (await overlay.getByRole("button", { name: "展开标注工具" }).boundingBox())!;
  const gapIsInteractive = await page.evaluate(({ x, y }) =>
    document.elementFromPoint(x - 2, y + 15)?.localName !== "prototype-annotation-toolbar", launcher);
  expect(gapIsInteractive).toBe(true);

  const before = await page.screenshot({ clip: { x: 0, y: 0, width: 600, height: 420 } });
  await page.route("**/project/annotation-toolbar.css", (route) => route.abort());
  await page.goto(url);
  await expect(overlay).toHaveCount(0);
  const after = await page.screenshot({ clip: { x: 0, y: 0, width: 600, height: 420 } });
  expect(after.equals(before)).toBe(true);
  await page.frameLocator("#mainFrame").getByRole("button", { name: "内页提交" }).click();
  await expect(page.frameLocator("#mainFrame").locator("output")).toHaveText("内页已提交");
});

test("工具停靠位置可拖动，在刷新后仍然保留", async ({ page }) => {
  await openFixture(page);
  const launcher = page.locator(toolbar).getByRole("button", { name: "展开标注工具" });
  await expect(launcher).toBeVisible();
  const before = (await launcher.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x - 120, before.y - 140, { steps: 6 });
  await page.mouse.up();
  const moved = (await launcher.boundingBox())!;
  expect(moved.x).toBeLessThan(before.x - 100);
  expect(moved.y).toBeLessThan(before.y - 100);
  await page.reload();
  await expect(launcher).toBeVisible();
  expect((await launcher.boundingBox())?.x).toBeCloseTo(moved.x);
  expect((await launcher.boundingBox())?.y).toBeCloseTo(moved.y);
});

test("标注保存后可在新标签恢复，重新上传原型后的唯一目标也能重新落钉", async ({ page, context }) => {
  const { url, project } = await openFixture(page);
  const layer = page.locator(toolbar);
  await layer.getByRole("button", { name: "展开标注工具" }).click();
  await page.locator("#region").click();
  await layer.getByRole("textbox", { name: "修改意见" }).fill("重新进入仍能看到");
  await layer.getByRole("button", { name: "添加" }).click();
  await expect(layer.getByRole("button", { name: "标注 1" })).toBeVisible();
  const next = await context.newPage();
  await next.goto(url);
  const restored = next.locator(toolbar);
  await restored.getByRole("button", { name: "展开标注工具" }).click();
  await restored.getByRole("button", { name: "标注 1" }).click();
  await expect(restored.getByRole("textbox", { name: "修改意见" })).toHaveValue("重新进入仍能看到");

  const revised = await page.request.post("/api/projects/" + project.id + "/file", {
    multipart: { name: "标注回归", file: {
      name: "revised.html", mimeType: "text/html", buffer: Buffer.from(
        '<!doctype html><main style="padding-top:220px"><section><div id="region">审批区</div></section></main>',
      ),
    } },
  });
  expect(revised.ok(), await revised.text()).toBe(true);
  await next.reload();
  await restored.getByRole("button", { name: "展开标注工具" }).click();
  await expect(restored.getByRole("button", { name: "标注 1" })).toBeVisible();
  const button = (await restored.getByRole("button", { name: "标注 1" }).boundingBox())!;
  expect(button.y).toBeGreaterThan(200);

  const removed = await page.request.post("/api/projects/" + project.id + "/file", {
    multipart: { name: "标注回归", file: {
      name: "removed.html", mimeType: "text/html", buffer: Buffer.from("<!doctype html><main>另一个页面</main>"),
    } },
  });
  expect(removed.ok(), await removed.text()).toBe(true);
  await next.reload();
  await restored.getByRole("button", { name: "展开标注工具" }).click();
  await expect(restored.getByRole("button", { name: "标注 1" })).toBeHidden();
  await restored.getByRole("button", { name: "本页标注" }).click();
  await expect(restored.getByRole("button", { name: /重新进入仍能看到.*待重新定位/ })).toBeVisible();
});

test("图片模式可保存图片标注，授权截图写入图片并释放媒体流", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
      configurable: true, value: async () => {
        const surface = document.createElement("canvas");
        surface.width = 160;
        surface.height = 90;
        const context = surface.getContext("2d")!;
        context.fillStyle = "#3355aa";
        context.fillRect(0, 0, 160, 90);
        const stream = surface.captureStream(30);
        const track = stream.getVideoTracks()[0];
        const nativeStop = track.stop.bind(track);
        track.stop = () => { document.documentElement.dataset.testCaptureEnded = "yes"; nativeStop(); };
        const refresh = setInterval(() => {
          if (track.readyState === "ended") return clearInterval(refresh);
          context.fillRect(0, 0, 160, 90);
        }, 30);
        return stream;
      },
    });
  });
  await openFixture(page);
  const layer = page.locator(toolbar);
  await layer.getByRole("button", { name: "展开标注工具" }).click();
  await layer.getByRole("button", { name: "图片模式" }).click();
  await page.locator("#region").click();
  await layer.getByRole("textbox", { name: "标注标题" }).fill("检查图片标注");
  await layer.getByRole("button", { name: "截取当前标签页", exact: true }).click();
  await expect(layer.getByRole("img", { name: "标注图片预览" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-test-capture-ended", "yes");
  await layer.getByRole("button", { name: "放大查看标注图片" }).click();
  const imageViewer = layer.getByRole("dialog", { name: "标注图片大图" });
  await expect(imageViewer.getByRole("img", { name: "标注图片" })).toBeVisible();
  await imageViewer.getByRole("button", { name: "关闭大图" }).click();
  await layer.getByRole("button", { name: "添加", exact: true }).click();
  await expect(layer.getByRole("button", { name: "标注 1" })).toBeVisible();
  await page.reload();
  await layer.getByRole("button", { name: "展开标注工具" }).click();
  await layer.getByRole("button", { name: "图片模式" }).click();
  await layer.getByRole("button", { name: "标注 1" }).click();
  await expect(layer.getByRole("textbox", { name: "标注标题" })).toHaveValue("检查图片标注");
  await expect(layer.getByRole("img", { name: "标注图片预览" })).toBeVisible();
  const download = page.waitForEvent("download");
  await layer.getByRole("button", { name: "下载图片" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
});

test("窄屏打开标注大图，可滚动查看原图并回到原型弹窗中的草稿", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 620 });
  await openFixture(page);
  await page.getByRole("button", { name: "打开弹窗" }).click();
  const layer = page.locator(toolbar);
  await layer.getByRole("button", { name: "展开标注工具" }).click();
  await layer.getByRole("button", { name: "图片模式" }).click();
  await page.getByRole("button", { name: "提交审批" }).click();
  const title = layer.getByRole("textbox", { name: "标注标题" });
  const note = layer.getByRole("textbox", { name: "修改意见" });
  await title.fill("检查窄屏布局");
  await note.fill("预览后继续编辑");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#16335e";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await layer.getByLabel("添加图片").setInputFiles({
    name: "wide.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });

  await layer.getByAltText("标注图片预览").click();
  const viewer = layer.getByRole("dialog", { name: "标注图片大图" });
  const image = viewer.getByRole("img", { name: "标注图片" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThan(390);
  await viewer.getByRole("button", { name: "原始大小" }).click();
  await expect.poll(() => image.evaluate((element) => element.getBoundingClientRect().width)).toBe(1200);
  const imageArea = viewer.getByRole("region", { name: "图片查看区域" });
  await imageArea.hover();
  await page.mouse.wheel(400, 200);
  await expect.poll(() => imageArea.evaluate((element) => Math.min(element.scrollLeft, element.scrollTop))).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  const thumbnail = layer.getByRole("button", { name: "放大查看标注图片" });
  await expect(viewer).toBeHidden();
  await expect(thumbnail).toBeFocused();
  await expect(page.locator("dialog[open] output")).toHaveText("等待提交");
  await expect(title).toHaveValue("检查窄屏布局");
  await expect(note).toHaveValue("预览后继续编辑");

  await thumbnail.press("Enter");
  await expect(viewer.getByRole("button", { name: "原始大小" })).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(viewer).toBeHidden();
  await layer.getByRole("button", { name: "复制图片" }).click();
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.read())[0]?.types)).toContain("image/png");
});

test("旧英文设置仍显示中文，配色、序号、详细导出与自动清除按偏好生效", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    const key = "prototype.annotation.settings";
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ language: "en", textColor: "#22c55e", imageColor: "#a855f7" }));
    }
  });
  await openFixture(page);
  const layer = page.locator(toolbar);
  const button = (name: string) => layer.getByRole("button", { name, exact: true });
  await button("展开标注工具").click();
  await button("标注设置").click();
  await expect(layer.getByRole("heading", { name: "标注设置", exact: true })).toBeVisible();
  await expect(button("EN")).toHaveCount(0);
  await expect(button("中文")).toHaveCount(0);
  await expect(button("文字颜色 · 绿色")).toHaveAttribute("aria-pressed", "true");
  await expect(button("图片颜色 · 紫色")).toHaveAttribute("aria-pressed", "true");
  await button("详细").click();
  await button("书签").click();
  await expect(button("书签")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await button("展开标注工具").click();
  await button("标注设置").click();
  await expect(button("文字颜色 · 绿色")).toHaveAttribute("aria-pressed", "true");
  await expect(button("图片颜色 · 紫色")).toHaveAttribute("aria-pressed", "true");
  await expect(button("详细")).toHaveAttribute("aria-pressed", "true");
  await expect(button("书签")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#region").click();
  await layer.getByRole("textbox", { name: "修改意见" }).fill("扩大字号");
  await button("添加").click();
  await expect(button("标注 1")).toBeVisible();
  await expect(layer).toHaveAttribute("data-pin-style", "bookmark");
  await button("复制全部").click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("计算样式");
  await expect(button("标注 1")).toBeVisible();
  await button("标注设置").click();
  await layer.getByRole("checkbox", { name: "用后自动清除" }).check();
  await button("复制全部").click();
  await expect(button("标注 1")).toBeHidden();
  await page.reload();
  await button("展开标注工具").click();
  await button("本页标注").click();
  await expect(layer.getByText("暂无标注", { exact: true })).toBeVisible();
});

test("单条删除可以独立撤销，关闭和超时后删除仍然生效", async ({ page }) => {
  await openFixture(page);
  const layer = page.locator(toolbar);
  const button = (name: string) => layer.getByRole("button", { name, exact: true });
  const notice = layer.getByRole("group", { name: "已删除标注" });
  await button("展开标注工具").click();
  for (const [selector, feedback] of [["#region", "区域反馈"], ["h1", "标题反馈"], ["#open", "弹窗反馈"]]) {
    await page.locator(selector).click();
    await layer.getByRole("textbox", { name: "修改意见" }).fill(feedback);
    await button("添加").click();
  }
  await page.clock.install();
  await button("本页标注").click();
  await button("删除标注 1").click();
  await expect(button("标注 1")).toHaveCount(0);
  await expect(button("删除标注 1")).toHaveCount(0);
  await button("标注 2").click();
  await button("删除").click();
  await expect(notice).toHaveCount(2);
  await notice.first().getByRole("button", { name: "撤销", exact: true }).click();
  await expect(button("标注 1")).toBeVisible();
  await expect(notice).toHaveCount(1);
  await notice.getByRole("button", { name: "关闭提示" }).click();
  await expect(notice).toHaveCount(0);
  await button("标注 3").click();
  await button("删除").click();
  await expect(notice).toBeVisible();
  await page.clock.runFor(5300);
  await expect(notice).toHaveCount(0);
  await page.reload();
  await button("展开标注工具").click();
  await button("标注 1").click();
  await expect(layer.getByRole("textbox", { name: "修改意见" })).toHaveValue("区域反馈");
  await expect(button("标注 2")).toHaveCount(0);
  await expect(button("标注 3")).toHaveCount(0);
});

test("清空本页先确认，撤销恢复本页及已加载内页的文字和原图", async ({ page }) => {
  await openFixture(page);
  const layer = page.locator(toolbar);
  const button = (name: string) => layer.getByRole("button", { name, exact: true });
  const confirm = layer.getByRole("dialog", { name: "清空本页标注" });
  await button("展开标注工具").click();
  await page.frameLocator("#mainFrame").getByRole("button", { name: "内页提交" }).click();
  await layer.getByRole("textbox", { name: "修改意见" }).fill("内页文字反馈");
  await button("添加").click();
  await expect(button("标注 1")).toBeVisible();
  await page.locator("#region").click();
  await layer.getByRole("textbox", { name: "修改意见" }).fill("首页文字反馈");
  await button("添加").click();
  await expect(button("标注 2")).toBeVisible();
  await button("图片模式").click();
  await page.locator("h1").click();
  await layer.getByRole("textbox", { name: "标注标题" }).fill("首页图片反馈");
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0nQAAAAASUVORK5CYII=", "base64");
  await layer.locator('input[type="file"]').setInputFiles({ name: "note.png", mimeType: "image/png", buffer: image });
  await button("添加").click();
  await expect(button("标注 3")).toBeVisible();
  await button("标注 3").click();
  await button("删除").click();
  await expect(button("标注 3")).toHaveCount(0);
  await button("撤销").click();
  await expect(button("标注 3")).toBeVisible();

  // Removing the frame makes its annotations fall outside the clear operation.
  await page.locator("#mainFrame").evaluate((frame) => frame.remove());
  await button("清空本页").click();
  await expect(confirm).toContainText("2 条标注");
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  await expect(button("标注 3")).toBeVisible();
  await button("清空本页").click();
  await confirm.getByRole("button", { name: "清空", exact: true }).click();
  await expect(button("标注 3")).toHaveCount(0);
  await button("本页标注").click();
  await expect(layer.getByText(/内页文字反馈/)).toBeVisible();
  await expect(layer.getByText(/首页文字反馈|首页图片反馈/)).toHaveCount(0);
  await button("撤销").click();
  await expect(layer.getByText(/首页文字反馈/)).toBeVisible();
  await expect(layer.getByText(/首页图片反馈/)).toBeVisible();

  await page.reload();
  await button("展开标注工具").click();
  await button("清空本页").click();
  await expect(confirm).toContainText("3 条标注");
  await confirm.getByRole("button", { name: "清空", exact: true }).click();
  await expect(layer.getByRole("group", { name: "已清空本页标注" })).toBeVisible();
  await button("撤销").click();
  await expect(button("标注 1")).toBeVisible();
  await expect(button("标注 2")).toBeVisible();
  await button("图片模式").click();
  await button("标注 3").click();
  await expect(layer.getByRole("textbox", { name: "标注标题" })).toHaveValue("首页图片反馈");
  const preview = layer.getByRole("img", { name: "标注图片预览" });
  await expect(preview).toBeVisible();
  const bytes = await preview.evaluate(async (img: HTMLImageElement) =>
    Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())));
  expect(Buffer.from(bytes)).toEqual(image);
});

test("撤销时另一个标签页已占用原序号，会保留两条标注", async ({ page, context }) => {
  const { url } = await openFixture(page);
  const layer = page.locator(toolbar);
  const button = (name: string) => layer.getByRole("button", { name, exact: true });
  await button("展开标注工具").click();
  await page.locator("#region").click();
  await layer.getByRole("textbox", { name: "修改意见" }).fill("原有标注");
  await button("添加").click();
  await button("标注 1").click();
  await button("删除").click();
  await expect(button("撤销")).toBeVisible();

  const secondPage = await context.newPage();
  await secondPage.goto(url);
  const secondLayer = secondPage.locator(toolbar);
  await secondLayer.getByRole("button", { name: "展开标注工具" }).click();
  await secondPage.locator("h1").click();
  await secondLayer.getByRole("textbox", { name: "修改意见" }).fill("另一个标签页的新标注");
  await secondLayer.getByRole("button", { name: "添加", exact: true }).click();
  await expect(secondLayer.getByRole("button", { name: "标注 1", exact: true })).toBeVisible();
  await secondPage.close();

  await button("撤销").click();
  await expect(button("标注 2")).toBeVisible();
  await page.reload();
  await button("展开标注工具").click();
  await button("本页标注").click();
  await expect(layer.getByText("#1 另一个标签页的新标注", { exact: true })).toBeVisible();
  await expect(layer.getByText("#2 原有标注", { exact: true })).toBeVisible();
});
