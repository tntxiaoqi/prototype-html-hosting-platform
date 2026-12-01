import { isDemoMode } from "@/lib/env";
import { getActiveAiAssistant } from "@/lib/ai-assistant-config";
import { rejectInvalidOrigin } from "@/lib/security";
import { authorizeVersionHistory, errorResponse, parseVersion, retryVersionAnalysis, versionHistoryResponse } from "@/lib/version-history";

export async function POST(request: Request, context: { params: Promise<{ id: string; version: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const params = await context.params;
  const access = await authorizeVersionHistory(params.id, true);
  if (access.response) return access.response;
  const version = parseVersion(params.version);
  if (!version || version === 1) return errorResponse("找不到可重试的版本分析", 404);
  if (isDemoMode || !(await getActiveAiAssistant()).apiKey) {
    return errorResponse("服务端尚未配置 AI 助手", 409);
  }
  if (!(await retryVersionAnalysis(access.project, version))) {
    return errorResponse("当前版本分析无法重试，请刷新版本历史", 409);
  }
  return versionHistoryResponse(access.project, access.canManage);
}
