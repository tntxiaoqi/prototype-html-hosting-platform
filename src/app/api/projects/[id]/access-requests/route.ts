import { z } from "zod";
import { accessApi, accessReason } from "@/lib/project-access-api";
import { AccessError, listAccessRequests, submitAccessRequest } from "@/lib/project-access";
import { readRequestJson } from "@/lib/request-json";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  return accessApi(request, id, async (actor) => ({ requests: await listAccessRequests(actor, id) }));
}

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return accessApi(request, id, async (actor) => {
    const parsed = z.object({ reason: accessReason }).safeParse(await readRequestJson(request));
    if (!parsed.success) throw new AccessError("请检查申请理由，最多 200 字", 400);
    return { request: await submitAccessRequest(actor, id, parsed.data.reason) };
  });
}
