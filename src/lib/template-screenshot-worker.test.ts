import { afterEach, describe, expect, it, vi } from "vitest";
import { captureLocalPrototypeScreenshot } from "@/lib/capture-preview";
import { demoStore } from "@/lib/demo-store";
import { captureNextTemplateScreenshot } from "@/lib/template-screenshot-worker";
import { createTemplate, getTemplateScreenshot, replaceTemplateFile } from "@/lib/templates";

vi.mock("@/lib/env", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/env")>(),
  isDemoMode: true,
}));
vi.mock("@/lib/capture-preview", () => ({ captureLocalPrototypeScreenshot: vi.fn() }));

const capture = vi.mocked(captureLocalPrototypeScreenshot);
const admin = demoStore.users.find((user) => user.role === "super_admin")!;
const fields = { name: "模板", description: "" };
function upload(html: string) {
  const content = Buffer.from(html);
  return {
    sourceKind: "html" as const, sourceName: "index.html", suggestedName: "template",
    entryPath: "index.html", totalSize: content.length, assets: [{ path: "index.html", content }],
  };
}

afterEach(() => {
  demoStore.templates.clear();
  capture.mockReset();
  vi.useRealTimers();
});

describe("template screenshot queue", () => {
  it("discards a capture finishing after a replacement capture", async () => {
    const original = await createTemplate(admin, fields, upload("<h1>Original</h1>"));
    let started!: () => void;
    let finish!: (image: Uint8Array) => void;
    const startedCapture = new Promise<void>((resolve) => { started = resolve; });
    capture.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve;
      started();
    }));
    const staleResult = captureNextTemplateScreenshot();
    await startedCapture;
    await replaceTemplateFile(admin, original.id, upload("<h1>Updated</h1>"));
    const bundle = demoStore.templates.get(original.id)!;
    capture.mockImplementationOnce(async ({ entryPath, readAsset }) => {
      expect(Buffer.from((await readAsset(entryPath))!).toString()).toBe("<h1>Updated</h1>");
      return new Uint8Array([2]);
    });
    await captureNextTemplateScreenshot();
    finish(new Uint8Array([1]));
    await staleResult;

    expect(await getTemplateScreenshot(original.id, original.id)).toBeNull();
    expect(await getTemplateScreenshot(original.id, bundle.bundleId)).toEqual(new Uint8Array([2]));
  });

  it("retries a failed capture without waiting for another upload", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const template = await createTemplate(admin, fields, upload("<h1>Retry</h1>"));
    capture.mockRejectedValueOnce(new Error("temporary Chromium error"));
    await captureNextTemplateScreenshot();
    expect(demoStore.templates.get(template.id)!.summary.previewStatus).toBe("failed");
    expect(await captureNextTemplateScreenshot()).toBe(false);

    vi.advanceTimersByTime(60_000);
    capture.mockResolvedValueOnce(new Uint8Array([3]));
    expect(await captureNextTemplateScreenshot()).toBe(true);
    expect(demoStore.templates.get(template.id)!.summary.previewStatus).toBe("ready");
    expect(await getTemplateScreenshot(template.id, template.id)).toEqual(new Uint8Array([3]));
  });
});
