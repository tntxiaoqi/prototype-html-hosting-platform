import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateVersionReport, VersionAnalysisError } from "@/lib/version-analysis";

const { query, lockQuery } = vi.hoisted(() => ({
  query: vi.fn(),
  lockQuery: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query,
  withTransaction: async (work: (client: { query: typeof lockQuery }) => unknown) =>
    work({ query: lockQuery }),
}));

vi.mock("@/lib/ai-assistant-config", () => ({
  getActiveAiAssistant: vi.fn().mockResolvedValue({ provider: "deepseek", apiKey: "api-key", model: "deepseek-v4-pro" }),
}));

vi.mock("@/lib/version-analysis", () => ({
  generateVersionReport: vi.fn(),
  VersionAnalysisError: class extends Error {
    constructor(message: string, readonly retryable: boolean) {
      super(message);
    }
  },
}));

const projectId = "f530e909-6ffc-4f0a-b31a-f54a6ba26617";
const claimToken = "28661ef2-3bc4-4be9-8d62-2cfbaa4ce64a";
const report = { rows: [], needsVerification: false };
const generate = vi.mocked(generateVersionReport);

function claim(standard: Partial<{
  attempts: number;
  status: "running" | "failed";
  before_path: string | null;
  after_path: string | null;
}> = {}) {
  query.mockResolvedValueOnce({
    rows: [{
      project_id: projectId,
      version: 2,
      status: "running",
      attempts: 1,
      claim_token: claimToken,
      before_path: "first/index.html",
      after_path: "second/index.html",
      ...standard,
    }],
  });
}

beforeEach(() => {
  query.mockReset().mockResolvedValue({ rows: [] });
  lockQuery.mockReset().mockResolvedValue({ rows: [{ id: projectId }] });
  generate.mockReset().mockResolvedValue(report);
});

describe("版本分析工作进程", () => {
  it("缺少 API 密钥时不读取队列或提交请求", async () => {
    const { processNextVersionAnalysis } = await import("@/lib/version-analysis-worker");

    await expect(processNextVersionAnalysis("  ")).resolves.toBe(false);
    expect(query).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it("分析版本快照并将报告写回当前认领的任务", async () => {
    const { processNextVersionAnalysis } = await import("@/lib/version-analysis-worker");
    claim();
    generate.mockImplementationOnce(async (_before, _after, _key, dispatch) => {
      await dispatch!("https://api.deepseek.com/chat/completions");
      return report;
    });
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));

    await expect(processNextVersionAnalysis("api-key", request, "deepseek", "deepseek-v4-pro")).resolves.toBe(true);
    expect(generate).toHaveBeenCalledWith("first/index.html", "second/index.html", "api-key", expect.any(Function), "deepseek", "deepseek-v4-pro");
    expect(request).toHaveBeenCalledOnce();
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [
      projectId, 2, claimToken, "completed", JSON.stringify(report), null, null,
    ]);
  });

  it("已关闭分析的项目不会向服务商发送正在准备的请求", async () => {
    const { processNextVersionAnalysis } = await import("@/lib/version-analysis-worker");
    claim();
    lockQuery.mockResolvedValueOnce({ rows: [] });
    generate.mockImplementationOnce(async (_before, _after, _key, dispatch) => {
      await dispatch!("https://api.deepseek.com/chat/completions");
      return report;
    });
    const request = vi.fn<typeof fetch>();

    await expect(processNextVersionAnalysis("api-key", request, "deepseek", "deepseek-v4-pro")).resolves.toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalledWith(expect.any(String), [
      projectId, 2, claimToken, "completed", expect.anything(), null, null,
    ]);
  });

  it("可重试的服务错误重新排队并设置未来的可用时间", async () => {
    const { processNextVersionAnalysis } = await import("@/lib/version-analysis-worker");
    claim();
    generate.mockRejectedValueOnce(new VersionAnalysisError("服务暂不可用", true));

    await expect(processNextVersionAnalysis("api-key")).resolves.toBe(true);
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [
      projectId, 2, claimToken, "queued", null, "服务暂不可用", expect.any(Number),
    ]);
    expect(query.mock.lastCall?.[1][6]).toBeGreaterThan(0);
  });

  it("最后一次尝试失败后停止重试", async () => {
    const { processNextVersionAnalysis } = await import("@/lib/version-analysis-worker");
    claim({ attempts: 3 });
    generate.mockRejectedValueOnce(new VersionAnalysisError("服务暂不可用", true));

    await expect(processNextVersionAnalysis("api-key")).resolves.toBe(true);
    expect(query).toHaveBeenLastCalledWith(expect.any(String), [
      projectId, 2, claimToken, "failed", null, "服务暂不可用", null,
    ]);
  });

  it("处理已过期且耗尽尝试次数的任务时不再调用分析服务", async () => {
    const { processNextVersionAnalysis } = await import("@/lib/version-analysis-worker");
    claim({ status: "failed", attempts: 3 });

    await expect(processNextVersionAnalysis("api-key")).resolves.toBe(true);
    expect(generate).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledOnce();
  });
});
