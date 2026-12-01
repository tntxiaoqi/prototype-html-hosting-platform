import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlatformClient } from "./platform";
import { readMarkdownSource, readPrototypeSource } from "./workspace";

let temporaryDirectory: string;
let workspace: string;

beforeEach(async () => {
  temporaryDirectory = await mkdtemp(path.join(tmpdir(), "oxygen-mcp-"));
  workspace = path.join(temporaryDirectory, "workspace");
  await mkdir(path.join(workspace, "dist", "styles"), { recursive: true });
  await writeFile(path.join(workspace, "dist", "index.html"), "<!doctype html><html>版本二</html>");
  await writeFile(path.join(workspace, "dist", "styles", "main.css"), "body { color: red }");
});

afterEach(() => rm(temporaryDirectory, { recursive: true, force: true }));

describe("MCP workspace source", () => {
  it("uploads Markdown bytes unchanged and restricts the file to the workspace", async () => {
    const markdown = Buffer.from("\uFEFF# 说明\r\n\r\n- 新增操作\r\n");
    await writeFile(path.join(workspace, "Guide.MD"), markdown);
    const source = await readMarkdownSource("Guide.MD", [workspace]);
    expect(source.name).toBe("Guide.MD");
    expect(Buffer.from(await source.arrayBuffer())).toEqual(markdown);
    await expect(readMarkdownSource("dist/index.html", [workspace])).rejects.toThrow(".md");
    await expect(readMarkdownSource(path.join(temporaryDirectory, "outside.md"), [workspace])).rejects.toThrow("工作区");
    await writeFile(path.join(workspace, "large.md"), Buffer.alloc(1024 * 1024 + 1));
    await expect(readMarkdownSource("large.md", [workspace])).rejects.toThrow("1 MiB");
  });

  it("packs relative assets and produces the same ZIP for an explicit retry", async () => {
    const first = await readPrototypeSource("dist", [workspace]);
    const second = await readPrototypeSource("dist", [workspace]);
    expect(first.name).toBe("dist.zip");
    const bytes = await first.arrayBuffer();
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(await second.arrayBuffer()));
    const archive = await JSZip.loadAsync(bytes);
    expect(Object.keys(archive.files)).toEqual(["index.html", "styles/main.css"]);
    expect(await archive.file("styles/main.css")?.async("string")).toContain("color: red");
  });

  it("requires a configured root and refuses an outside file or directory junction", async () => {
    const outside = path.join(temporaryDirectory, "outside");
    await mkdir(outside);
    await writeFile(path.join(outside, "index.html"), "<html>本地文件</html>");
    await symlink(outside, path.join(workspace, "dist", "outside"), "junction");
    await expect(readPrototypeSource("dist", [])).rejects.toThrow("OXYGEN_MCP_WORKSPACE");
    await expect(readPrototypeSource(path.join(outside, "index.html"), [workspace])).rejects.toThrow("工作区");
    await expect(readPrototypeSource("dist", [workspace])).rejects.toThrow("链接");
  });

  it("keeps local MCP configuration out of a directory upload", async () => {
    for (const directory of [".codex", ".cursor"]) {
      await mkdir(path.join(workspace, "dist", directory));
      await writeFile(path.join(workspace, "dist", directory, "configuration"), "private config");
    }
    const archive = await JSZip.loadAsync(await (await readPrototypeSource("dist", [workspace])).arrayBuffer());
    expect(Object.keys(archive.files)).toEqual(["index.html", "styles/main.css"]);
  });
});

describe("MCP platform client", () => {
  const operationId = "69dbb4aa-00f9-46ac-85fb-5ac878147217";
  const projectId = "ef907294-6158-423e-8fc9-b655bd979d46";

  it("retries a transient upload with the same operation ID and file", async () => {
    const file = await readPrototypeSource("dist/index.html", [workspace]);
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({}, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ projectId, version: 2 }));
    const client = createPlatformClient("https://example.com/manage", "test-token", fetcher);
    const form = new FormData();
    form.set("operationId", operationId);
    form.set("expectedVersion", "1");
    form.set("file", file);
    await expect(client.request(`/projects/${projectId}`, form)).resolves.toEqual({ projectId, version: 2 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetcher.mock.calls) {
      expect(String(url)).toBe(`https://example.com/manage/api/mcp/projects/${projectId}`);
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-token");
      expect((init?.body as FormData).get("operationId")).toBe(operationId);
      expect((init?.body as FormData).get("file")).toBe(form.get("file"));
    }
  });

  it("returns the current version when a stale update conflicts", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      message: "原型已更新",
      code: "VERSION_CONFLICT",
      currentVersion: 2,
    }, { status: 409 }));
    const client = createPlatformClient("https://example.com/manage", "test-token", fetcher);
    await expect(client.request(`/projects/${projectId}`, new FormData())).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
      currentVersion: 2,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(() => createPlatformClient("http://example.com/manage", "test-token")).toThrow("HTTPS");
  });
});
