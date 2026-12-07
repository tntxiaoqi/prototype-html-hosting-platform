import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { DingTalkError, testDingTalkConnection } from "@/lib/dingtalk";
import { loadDingTalkCredentials, saveDingTalkSettings } from "@/lib/dingtalk-config";
import { isDemoMode } from "@/lib/env";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";

const schema = z.strictObject({
  clientId: z.string().trim().min(1).max(128).regex(/^[!-~]+$/),
  agentId: z.string().trim().regex(/^[1-9]\d{0,15}$/).refine((value) => Number.isSafeInteger(Number(value))),
  clientSecret: z.string().trim().min(1).max(512).regex(/^[!-~]+$/).optional(),
  loginEnabled: z.boolean().optional(),
});

function respond(message: string, status = 200) {
  return Response.json({ message }, { status, headers: { "cache-control": "private, no-store" } });
}

async function handle(request: Request, save: boolean) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  if ((await getCurrentUser())?.role !== "super_admin") return respond("仅超级管理员可以配置钉钉。", 403);
  if (isDemoMode) return respond("当前为演示模式，请在连接数据库的部署中配置钉钉。", 409);
  const input = schema.safeParse(await readRequestJson(request));
  if (!input.success) return respond("请检查 Client ID、Client Secret 和 AgentId。", 400);
  const { clientId, clientSecret } = input.data;
  try {
    const existing = clientSecret === undefined ? await loadDingTalkCredentials() : null;
    const secret = clientSecret ?? (existing?.clientId === clientId ? existing.clientSecret : null);
    if (!secret) return respond("请输入此应用的 Client Secret。", 400);
    if (save) {
      return await saveDingTalkSettings(input.data)
        ? respond("钉钉配置已保存。")
        : respond("配置已变更，请刷新页面后重试。", 409);
    }
    await testDingTalkConnection({ clientId, clientSecret: secret });
    return respond("钉钉应用凭据验证通过。");
  } catch (error) {
    if (error instanceof DingTalkError) return respond(error.message, 422);
    return respond(save ? "暂时无法保存钉钉配置。" : "暂时无法完成连接测试。", 500);
  }
}

export const POST = (request: Request) => handle(request, false);
export const PUT = (request: Request) => handle(request, true);
