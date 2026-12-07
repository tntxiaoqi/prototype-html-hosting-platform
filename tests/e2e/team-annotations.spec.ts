import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";

const previewPort = process.env.E2E_REVIEW_VIEWER_PORT;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j710AAAAASUVORK5CYII=", "base64");

async function login(page: Page, account: string) {
  expect((await page.request.post("/api/auth/login", { data: { account, password: "Prototype@123" } })).ok()).toBeTruthy();
}

async function prototypeArchive(updated = false) {
  const zip = new JSZip();
  zip.file("index.html", '<!doctype html><meta charset="utf-8"><iframe id="mainFrame" title="Axure 内页" src="page.html" style="width:600px;height:400px"></iframe>');
  zip.file("page.html", '<!doctype html><meta charset="utf-8"><button onclick="document.querySelector(\'dialog\').showModal()">打开弹窗</button>' +
    (updated ? '<div style="height:100px">新版</div>' : "") +
    '<dialog open><button id="confirm" data-testid="approval" onclick="document.querySelector(\'output\').textContent=\'已触发\'">提交</button><output>等待提交</output></dialog>');
  return { name: "review.zip", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) };
}

test("部门人员列表含钉钉绑定状态", async ({ page }) => {
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  await login(page, "admin");
  await page.goto("/admin/organization");
  await expect(page.getByRole("columnheader", { name: "钉钉绑定" })).toBeVisible();
  const binding = page.getByRole("row", { name: /演示管理员/ }).getByText("未绑定");
  await expect(binding).toBeVisible();
  await expect(binding).toHaveClass("status-tag");
});

test("团队成员跨浏览器共享标注、附件和早期版本，只有作者能写入", async ({ page, browser }) => {
  test.skip(!previewPort, "Set E2E_REVIEW_VIEWER_PORT to exercise the isolated preview origin");
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
      value: async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 80;
        canvas.height = 60;
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#3465b4";
        const stream = canvas.captureStream(30);
        const [track] = stream.getTracks();
        const refresh = window.setInterval(() => {
          if (track.readyState === "ended") return window.clearInterval(refresh);
          context.fillRect(0, 0, 80, 60);
        }, 30);
        return stream;
      },
    });
  });
  expect((await page.request.post("/api/test/reset")).ok()).toBeTruthy();
  await login(page, "admin");
  const created = await page.request.post("/api/projects", { multipart: { name: "团队评审原型", file: await prototypeArchive() } });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { project } = await created.json();
  const projectApi = "/api/projects/" + project.id;
  const review = "/projects/" + project.id + "/review";
  const api = projectApi + "/annotations";
  expect((await page.request.patch(projectApi, { data: { collaborationDepartmentIds: ["dept-data"] } })).ok()).toBeTruthy();

  await page.goto("/projects");
  await expect(page.getByRole("link", { name: "打开原型 团队评审原型" })).toHaveAttribute("href", review);
  await page.goto(review);
  await expect(page.locator('iframe[title="团队评审原型"]')).toHaveAttribute("src", new RegExp(":" + previewPort + "/version-viewer/"));
  const inside = page.frameLocator('iframe[title="团队评审原型"]').frameLocator("#mainFrame");
  const toolbar = page.locator("prototype-annotation-toolbar");
  await expect(toolbar.getByRole("button", { name: "文本标注" })).toBeHidden();
  await inside.getByRole("button", { name: "提交" }).click();
  await expect(inside.locator("output")).toHaveText("已触发");
  await inside.locator("output").evaluate((node) => { node.textContent = "等待提交"; });
  await toolbar.getByRole("button", { name: "展开标注工具" }).click();
  await toolbar.getByRole("button", { name: "图片模式" }).click();
  await inside.getByRole("button", { name: "提交" }).click();
  await expect(inside.locator("output")).toHaveText("等待提交");
  await toolbar.getByLabel("修改意见").fill("建议禁止重复提交");
  await toolbar.getByLabel("添加图片").setInputFiles({ name: "note.png", mimeType: "image/png", buffer: png });
  await toolbar.getByRole("button", { name: "添加", exact: true }).click();
  await expect(toolbar.getByText("已保存团队标注")).toBeVisible();
  const pin = toolbar.getByRole("button", { name: /^标注 \d+$/ });
  await expect(pin).toBeVisible();
  await expect(pin).toHaveAttribute("data-owner", "self");
  const { annotations: [note] } = await (await page.request.get(api + "?version=1")).json();
  expect(note.anchor).toMatchObject({ kind: "element", page: "page.html", frame: "mainFrame" });
  await toolbar.getByRole("button", { name: "截取当前标签页" }).first().click();
  await expect(toolbar.getByAltText("标注图片预览")).toBeVisible();
  await toolbar.getByLabel("标注标题").fill("审核截图");
  await toolbar.getByRole("button", { name: "添加", exact: true }).click();
  await expect(toolbar.getByText("已保存团队标注")).toBeVisible();

  const collaborator = await browser.newPage();
  const outside = await browser.newPage();
  const visitor = await browser.newContext();
  try {
    await login(collaborator, "data01");
    await login(outside, "designer01");
    await collaborator.goto(review);
    const teamToolbar = collaborator.locator("prototype-annotation-toolbar");
    await teamToolbar.getByRole("button", { name: "展开标注工具" }).click();
    await teamToolbar.getByRole("button", { name: "图片模式" }).click();
    const teamPin = teamToolbar.getByRole("button", { name: /^标注 \d+$/ });
    await expect(teamPin).toHaveAttribute("data-owner", "teammate");
    expect(await teamPin.evaluate((element) => getComputedStyle(element).getPropertyValue("--accent").trim()))
      .not.toBe(await pin.evaluate((element) => getComputedStyle(element).getPropertyValue("--accent").trim()));
    await teamToolbar.getByRole("button", { name: "本页标注" }).click();
    await teamToolbar.getByRole("button", { name: /审核截图/ }).click();
    await expect(teamToolbar.getByAltText("标注图片预览")).toBeVisible();
    await teamToolbar.getByRole("button", { name: "本页标注" }).click();
    await teamToolbar.getByRole("button", { name: /建议禁止重复提交/ }).click();
    await expect(teamToolbar.getByText("演示管理员 · 来源版本 V1")).toBeVisible();
    await teamToolbar.getByAltText("标注图片预览").click();
    const imageViewer = teamToolbar.getByRole("dialog", { name: "标注图片大图" });
    const image = imageViewer.getByRole("img", { name: "标注图片" });
    await expect(image).toBeVisible();
    const previewBytes = await image.evaluate(async (element: HTMLImageElement) =>
      Array.from(new Uint8Array(await (await fetch(element.src)).arrayBuffer())));
    expect(Buffer.from(previewBytes)).toEqual(png);
    await imageViewer.getByRole("button", { name: "关闭大图" }).click();
    await expect(teamToolbar.getByText("演示管理员 · 来源版本 V1")).toBeVisible();
    expect(await (await collaborator.request.get(note.imageUrl)).body()).toEqual(png);
    const viewerBase = "http://127.0.0.1:" + previewPort;
    expect((await collaborator.request.get(viewerBase + note.imageUrl)).status()).toBe(404);
    expect((await collaborator.request.get(viewerBase + api + "?version=1")).status()).toBe(404);
    expect((await collaborator.request.get(viewerBase + review)).status()).toBe(404);
    await expect(teamToolbar.getByRole("button", { name: "保存", exact: true })).toBeHidden();
    expect((await collaborator.request.delete(api + "/" + note.id)).status()).toBe(404);
    expect((await outside.request.get(api + "?version=1")).status()).toBe(404);
    expect((await outside.request.get(note.imageUrl)).status()).toBe(404);
    expect((await visitor.request.get(note.imageUrl)).status()).toBe(401);

    const updated = await page.request.post(projectApi + "/file", { multipart: { file: await prototypeArchive(true) } });
    expect(updated.ok(), await updated.text()).toBeTruthy();
    await collaborator.goto(review);
    await teamToolbar.getByRole("button", { name: "展开标注工具" }).click();
    await teamToolbar.getByRole("button", { name: "图片模式" }).click();
    await teamToolbar.getByRole("button", { name: "本页标注" }).click();
    await expect(teamToolbar.getByRole("link", { name: "查看原版 V1" })).toHaveCount(2);
    await expect(teamPin).toBeVisible();
    await page.reload();
    await toolbar.getByRole("button", { name: "展开标注工具" }).click();
    await toolbar.getByRole("button", { name: "本页标注" }).click();
    await toolbar.getByRole("button", { name: /建议禁止重复提交/ }).click();
    await expect(toolbar.getByAltText("标注图片预览")).toBeVisible();
    await toolbar.getByLabel("修改意见").fill("已补充复现步骤");
    await toolbar.getByRole("button", { name: "保存", exact: true }).click();
    await expect(toolbar.getByText("已保存团队标注")).toBeVisible();
    expect((await page.request.patch(projectApi, { data: { collaborationDepartmentIds: [] } })).ok()).toBeTruthy();
    expect((await collaborator.request.get(note.imageUrl)).status()).toBe(404);
    await toolbar.getByRole("button", { name: "本页标注" }).click();
    await toolbar.getByRole("button", { name: /已补充复现步骤/ }).click();
    await toolbar.getByRole("button", { name: "删除", exact: true }).click();
    await expect(toolbar.getByRole("group", { name: "已删除标注" })).toBeVisible();
    expect((await page.request.get(note.imageUrl)).status()).toBe(404);
    await toolbar.getByRole("button", { name: "撤销" }).click();
    expect(await (await page.request.get(note.imageUrl)).body()).toEqual(png);
  } finally {
    await Promise.all([collaborator.close(), outside.close(), visitor.close()]);
  }
});
