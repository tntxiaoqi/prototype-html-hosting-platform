import { afterEach, describe, expect, it, vi } from "vitest";
import { prototypeAssetResponse, prototypeHtmlResponse, viewerAnnotationVersion, viewerMessagePage, viewerReturnTo } from "@/lib/viewer-response";

afterEach(() => vi.unstubAllEnvs());

it("uses the platform logo for the viewer message and its browser tab", async () => {
  const html = await viewerMessagePage({ title: "访问原型", message: "请输入分享密码", passwordForm: true }).text();
  expect(html).toMatch(/<link rel="icon" type="image\/png" href="https?:\/\/[^"]+\/project\/platform-logo\.png">/);
  expect(html).toMatch(/<img class="mark" src="https?:\/\/[^"]+\/project\/platform-logo\.png" alt="" width="44" height="44">/);
});

describe("floating annotation toolbar", () => {
  it("保留关闭开关和缩略图请求的原始 HTML", async () => {
    const html = '<!doctype html><head><base href="/fixed/"></head><body>正文</body>';
    const normal = new Request("https://prototype.test/project/current/");
    const capture = new Request(normal, { headers: { "x-prototype-preview-capture": "1" } });
    vi.stubEnv("PROTOTYPE_ANNOTATIONS_ENABLED", "false");
    expect(await prototypeHtmlResponse(html, {
      basePath: "/original/", annotationVersion: viewerAnnotationVersion(normal, 4),
    }).text()).toBe(html);
    vi.stubEnv("PROTOTYPE_ANNOTATIONS_ENABLED", "true");
    expect(await prototypeHtmlResponse(html, {
      basePath: "/original/", annotationVersion: viewerAnnotationVersion(capture, 4),
    }).text()).toBe(html);
  });

  it("异步挂载工具条，保留自定义 base 和原始文档", async () => {
    const html = '<!doctype html><head><base href="https://assets.example.test/page/"><title>原型</title></head><body>正文</body>';
    const body = await prototypeHtmlResponse(html, { basePath: "/original/", annotationVersion: 4 }).text();
    expect(body).toMatch(/<script async src="https?:\/\/[^"]+\/project\/annotation-toolbar\.js" data-prototype-version="4"><\/script>/);
    expect(body.replace(/<script async[^>]*><\/script>/, "")).toBe(html);
  });

  it("将无法安全转换的资源按原始字节透传", async () => {
    const bytes = Uint8Array.from([0xc3, 0x28]);
    for (const asset of ["source.html", "original.svg"]) {
      const response = prototypeAssetResponse(bytes, asset, undefined, 4);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    }
  });
});

describe("viewerReturnTo", () => {
  it("为 Next.js 剥离基础路径后的请求补回 /manage", () => {
    const result = viewerReturnTo(
      "https://prototype-demo.example.com/project/demo123/?from=square",
      "https://prototype-demo.example.com/manage",
    );

    expect(result.toString()).toBe(
      "https://prototype-demo.example.com/manage/project/demo123/?from=square",
    );
  });

  it("使用配置的演示域名，避免信任请求 Host", () => {
    const result = viewerReturnTo(
      "https://untrusted.example/project/demo123/",
      "https://prototype-demo.example.com/manage",
    );

    expect(result.origin).toBe("https://prototype-demo.example.com");
    expect(result.pathname).toBe("/manage/project/demo123/");
  });

  it("请求路径已有基础路径时不会重复添加", () => {
    const result = viewerReturnTo(
      "https://prototype-demo.example.com/manage/project/demo123/",
      "https://prototype-demo.example.com/manage",
    );

    expect(result.pathname).toBe("/manage/project/demo123/");
  });
});
