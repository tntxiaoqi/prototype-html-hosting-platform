import { z } from "zod";
import { AI_PROVIDERS } from "@/lib/ai-assistant-providers";
import { isDemoMode } from "@/lib/env";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import { authorizeVersionHistory, errorResponse, setVersionAnalysisEnabled, versionHistoryResponse } from "@/lib/version-history";

const settings = z.object({ analysisEnabled: z.boolean(), provider: z.enum(AI_PROVIDERS).optional() });

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await authorizeVersionHistory(id);
  if (access.response) return access.response;
  return versionHistoryResponse(access.project, access.canManage, access.actorId);
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const { id } = await context.params;
  const access = await authorizeVersionHistory(id, true);
  if (access.response) return access.response;
  const parsed = settings.safeParse(await readRequestJson(request));
  if (!parsed.success) return errorResponse("请选择是否启用 AI 变更分析", 400);
  if (isDemoMode) return errorResponse("内存演示模式不支持 AI 分析", 409);
  const updated = await setVersionAnalysisEnabled(access.project, parsed.data.analysisEnabled, parsed.data.provider ?? "deepseek");
  if (updated === "not-found") return errorResponse("原型不存在或无权管理", 404);
  if (updated === "configuration-changed") return errorResponse("AI 服务配置已变化，请刷新版本历史后再试", 409);
  return versionHistoryResponse(access.project, access.canManage, access.actorId);
}
