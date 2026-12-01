import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getAiAssistantSettings, saveAiAssistant } from "@/lib/ai-assistant-config";
import { AI_PROVIDERS, aiProviders } from "@/lib/ai-assistant-providers";
import { isDemoMode } from "@/lib/env";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import { testAiAssistantConnection, VersionAnalysisError } from "@/lib/version-analysis";

const settings = z.strictObject({
  provider: z.enum(AI_PROVIDERS).default("deepseek"),
  model: z.string().trim().min(1).max(100).optional(),
  apiKey: z.string().trim().min(1).max(512).regex(/^[!-~]+$/).optional(),
});

function respond(body: object, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

async function handle(request: Request, save: boolean) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (user?.role !== "super_admin") return respond({ message: "仅超级管理员可以配置 AI 助手" }, 403);
  if (isDemoMode) return respond({ message: "当前为演示模式，请在连接数据库的部署中配置 AI 助手。" }, 409);

  const result = settings.safeParse(await readRequestJson(request));
  if (!result.success) return respond({ message: "请选择服务商并填写完整的 API Key。" }, 400);
  const { provider, apiKey } = result.data;
  const { label, models } = aiProviders[provider];
  const current = await getAiAssistantSettings(provider);
  const model = result.data.model ?? current.model;
  if (!models.includes(model)) return respond({ message: "请选择该服务商支持的模型。" }, 400);
  const key = apiKey ?? current.apiKey;
  if (!key) return respond({ message: `请先输入 ${label} 的 API Key。` }, 400);

  try {
    await testAiAssistantConnection(provider, key, fetch, model);
  } catch (error) {
    if (error instanceof VersionAnalysisError) return respond({ message: error.message }, 422);
    return respond({ message: "暂时无法完成连接测试。" }, 502);
  }

  if (save) {
    try {
      if (!(await saveAiAssistant(provider, key, Boolean(apiKey), model))) {
        return respond({ message: "配置已变更，请刷新页面后重试。" }, 409);
      }
    } catch {
      return respond({ message: "未能保存密钥，请确认数据库和服务端加密配置后重试。" }, 500);
    }
  }
  return respond({
    message: save ? `已保存 ${label} 的 ${model} 模型。` : `连接测试通过，${model} 可用。`,
  });
}

export async function POST(request: Request) {
  return handle(request, false);
}

export async function PUT(request: Request) {
  return handle(request, true);
}
