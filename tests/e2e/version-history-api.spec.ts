import { expect, test, type APIRequestContext } from "@playwright/test";
import JSZip from "jszip";

async function upload(request: APIRequestContext, url: string, label: string, zipped = false) {
  const html = `<!doctype html><html><head><link rel="stylesheet" href="assets/site.css"></head><body><a href="details.html">${label}</a></body></html>`;
  let file: { name: string; mimeType: string; buffer: Buffer } = {
    name: "prototype.html", mimeType: "text/html", buffer: Buffer.from(html),
  };
  if (zipped) {
    const zip = new JSZip();
    zip.file("index.html", html);
    zip.file("details.html", `<!doctype html><html><body>详情 ${label}</body></html>`);
    zip.file("assets/site.css", `/* ${label} */`);
    file = { name: "prototype.zip", mimeType: "application/zip", buffer: await zip.generateAsync({ type: "nodebuffer" }) };
  }
  const response = await request.post(url, { multipart: { name: "版本回归测试", file } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).project;
}

test("连续发布保留每版页面和资源，现有访问地址继续打开新版", async ({ request, playwright, baseURL }) => {
  await request.post("/api/test/reset");
  const login = await request.post("/api/auth/login", {
    data: { account: "admin", password: "Prototype@123" },
  });
  expect(login.ok()).toBeTruthy();
  const project = await upload(request, "/api/projects", "原始 HTML");
  const endpoint = `/api/projects/${project.id}`;
  await upload(request, `${endpoint}/file`, "第二版", true);
  await upload(request, `${endpoint}/file`, "第三版", true);

  const response = await request.get(`${endpoint}/versions`);
  expect(response.ok()).toBeTruthy();
  const history = await response.json();
  expect(history.versions.map((item: { version: number; status: string }) => [item.version, item.status]))
    .toEqual([[3, "disabled"], [2, "disabled"], [1, "initial"]]);
  const [current, previous, original] = history.versions;
  expect(await (await request.get(original.viewerUrl)).text()).toContain("原始 HTML");
  expect(await (await request.get(previous.viewerUrl)).text()).toContain("第二版");
  expect(await (await request.get(new URL("details.html", previous.viewerUrl).href)).text()).toContain("详情 第二版");
  expect(await (await request.get(new URL("assets/site.css", previous.viewerUrl).href)).text()).toContain("第二版");
  expect(await (await request.get(new URL("assets/site.css", current.viewerUrl).href)).text()).toContain("第三版");
  expect(await (await request.get(`/project/${project.publicCode}/`)).text()).toContain("第三版");

  const anonymous = await playwright.request.newContext({ baseURL });
  try {
    expect((await anonymous.get(`${endpoint}/versions`)).status()).toBe(401);
    expect((await anonymous.get(new URL("assets/site.css", previous.viewerUrl).href, { maxRedirects: 0 })).status()).toBe(404);
  } finally {
    await anonymous.dispose();
  }

  expect((await request.delete(endpoint)).ok()).toBeTruthy();
  expect((await request.get(previous.viewerUrl)).status()).toBe(404);
});
