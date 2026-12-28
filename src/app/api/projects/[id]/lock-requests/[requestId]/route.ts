import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getProjectLockState } from "@/lib/project-locking";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import { cancelProjectLockRequest, confirmProjectLockRequest, ProjectLockError } from "@/lib/project-locking";

const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({
  action: z.enum(["confirm", "reject", "cancel"]),
  reason: z.string().trim().max(200).optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string; requestId: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401, headers });
  const parsed = schema.safeParse(await readRequestJson(request));
  if (!parsed.success) return NextResponse.json({ message: "请求参数无效" }, { status: 400, headers });
  const { requestId } = await context.params;
  try {
    const { id } = await context.params;
    const result = parsed.data.action === "cancel"
      ? await cancelProjectLockRequest(user, id, requestId)
      : await confirmProjectLockRequest(user, id, requestId, parsed.data.action, parsed.data.reason);
    const state = await getProjectLockState(id, user.id);
    return NextResponse.json({ state, request: result }, { headers });
  } catch (error) {
    const status = error instanceof ProjectLockError ? error.status : error instanceof Error && error.message.includes("无权") ? 403 : 400;
    return NextResponse.json({ message: error instanceof Error ? error.message : "请求处理失败" }, { status, headers });
  }
}
