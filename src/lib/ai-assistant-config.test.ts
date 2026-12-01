import { afterEach, describe, expect, it, vi } from "vitest";
import { getActiveAiAssistant, getAiAssistantConfiguration, saveAiAssistant } from "@/lib/ai-assistant-config";
import { testAiAssistantConnection } from "@/lib/version-analysis";
import { query } from "@/lib/db";

vi.mock("@/lib/db", () => {
  const query = vi.fn();
  return {
    query,
    withTransaction: (work: (client: { query: typeof query }) => Promise<unknown>) => work({ query }),
  };
});
vi.mock("@/lib/env", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/env")>();
  return {
    env: { ...original.env, sharePasswordEncryptionKey: "x".repeat(32) },
    isDemoMode: false,
  };
});

const database = vi.mocked(query);

afterEach(() => {
  vi.unstubAllEnvs();
  database.mockReset();
});

describe("AI 助手配置", () => {
  it("保留旧的 DeepSeek 环境变量，切换后使用独立保存的 Codex 密钥", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "legacy-key");
    database.mockResolvedValue({ rows: [{ active_provider: "deepseek" }] } as never);
    await expect(getActiveAiAssistant()).resolves.toEqual({ provider: "deepseek", apiKey: "legacy-key", model: "deepseek-flash" });
    await expect(saveAiAssistant("codex", "new-test-key", true, "gpt-6-sol")).resolves.toBe(true);
    const [, values] = database.mock.calls.find(([sql]) =>
      String(sql).includes("codex_encrypted_api_key = $3"),
    )!;
    const saved = values![2];
    expect(typeof saved).toBe("string");
    expect(saved).not.toContain("new-test-key");
    database.mockResolvedValue({ rows: [{ active_provider: "codex", codex_encrypted_api_key: saved }] } as never);
    await expect(getActiveAiAssistant()).resolves.toEqual({ provider: "codex", apiKey: "new-test-key", model: "gpt-6-sol" });
    await expect(getAiAssistantConfiguration()).resolves.toEqual({
      activeProvider: "codex",
      providers: {
        deepseek: { configured: true, source: "environment", model: "deepseek-flash" },
        codex: { configured: true, source: "database", model: "gpt-6-sol" },
      },
    });
  });

  it("已保存的密钥无法解密时标记未就绪", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "legacy-key");
    database.mockResolvedValue({ rows: [{ active_provider: "deepseek", deepseek_encrypted_api_key: "invalid" }] } as never);
    await expect(getActiveAiAssistant()).resolves.toEqual({ provider: "deepseek", apiKey: null, model: "deepseek-flash" });
    expect((await getAiAssistantConfiguration()).providers.deepseek).toEqual({ configured: false, source: "database", model: "deepseek-flash" });
  });

  it("仅更换模型时复用密钥，并保留各服务商独立设置", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "legacy-key");
    database.mockResolvedValue({ rows: [{
      active_provider: "deepseek",
      deepseek_model: "deepseek-flash",
      codex_model: "gpt-6-luna",
    }] } as never);
    await expect(saveAiAssistant("deepseek", "legacy-key", false, "deepseek-v4-pro")).resolves.toBe(true);
    const updates = database.mock.calls.filter(([sql]) => String(sql).startsWith("update"));
    expect(updates).toHaveLength(1);
    expect(updates[0][0]).toContain("deepseek_model = $2");
    expect(updates[0][0]).not.toContain("encrypted_api_key");
    expect(updates[0][1]).toEqual(["deepseek", "deepseek-v4-pro"]);

    database.mockResolvedValue({ rows: [{
      active_provider: "deepseek",
      deepseek_model: "deepseek-v4-pro",
      codex_model: "gpt-6-luna",
    }] } as never);
    expect((await getActiveAiAssistant()).model).toBe("deepseek-v4-pro");
    expect((await getAiAssistantConfiguration()).providers.codex.model).toBe("gpt-6-luna");
  });

  it.each([
    [401, /401/],
    [403, /403/],
    [402, /余额/],
  ] as const)("让管理员辨别模型接口的 %s 错误", async (status, message) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status }));
    await expect(testAiAssistantConnection("deepseek", "test-key", request)).rejects.toThrow(message);
  });

  it("用选中的模型测试 DeepSeek", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ finish_reason: "stop", message: { content: "OK" } }],
    }));
    await expect(testAiAssistantConnection("deepseek", "test-key", request, "deepseek-v4-pro")).resolves.toBeUndefined();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "deepseek-v4-pro",
      response_format: { type: "text" },
      messages: [{ role: "user", content: "Reply with the single word OK." }],
    });
  });

  it("使用 OpenAI Responses API 验证 Codex，密钥只进入请求头", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: '{"ok":true}' }] }],
    }));
    await expect(testAiAssistantConnection("codex", "test-openai-key", request, "gpt-6.2-sol")).resolves.toBeUndefined();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-openai-key");
    expect(String(init?.body)).not.toContain("test-openai-key");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "gpt-6.2-sol",
      reasoning: { effort: "low" },
      store: false,
      text: { format: { type: "json_schema", strict: true } },
    });
  });
});
