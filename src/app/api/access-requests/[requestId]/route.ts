import { z } from "zod";
import { accessApi, accessReason } from "@/lib/project-access-api";
import { AccessError, decideAccessRequest, readAccessRequest } from "@/lib/project-access";
import { readRequestJson } from "@/lib/request-json";

type Context = { params: Promise<{ requestId: string }> };

export async function GET(request: Request, context: Context) {
  const { requestId } = await context.params;
  return accessApi(request, requestId, async (actor) => ({ request: await readAccessRequest(actor, requestId) }));
}

export async function PATCH(request: Request, context: Context) {
  const { requestId } = await context.params;
  return accessApi(request, requestId, async (actor) => {
    const parsed = z.object({
      action: z.enum(["approve", "reject", "revoke"]), reason: accessReason,
    }).safeParse(await readRequestJson(request));
    if (!parsed.success) throw new AccessError("请检查操作类型和理由，最多 200 字", 400);
    return { request: await decideAccessRequest(actor, requestId, parsed.data.action, parsed.data.reason) };
  });
}
