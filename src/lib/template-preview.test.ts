import { afterEach, describe, expect, it, vi } from "vitest";
import { createTemplatePreviewToken, getTemplatePreviewBundleId } from "@/lib/template-preview";

afterEach(() => vi.useRealTimers());

describe("template preview token", () => {
  it("allows only the intended template until the expiration time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    const template = "a13bc8ec-bdf1-4834-85b5-c4cbd802010d";
    const otherTemplate = "fa225bdc-0787-4a42-9951-04d6344e7652";
    const bundle = "d092f483-acb0-42ff-ad6d-d54491764898";
    const token = createTemplatePreviewToken(template, bundle);

    expect(getTemplatePreviewBundleId(template, token)).toBe(bundle);
    expect(getTemplatePreviewBundleId(otherTemplate, token)).toBeNull();
    expect(getTemplatePreviewBundleId(template, token.replace(bundle, template))).toBeNull();
    expect(getTemplatePreviewBundleId(template, "invalid")).toBeNull();
    vi.advanceTimersByTime(30 * 60_000);
    expect(getTemplatePreviewBundleId(template, token)).toBeNull();
  });
});
