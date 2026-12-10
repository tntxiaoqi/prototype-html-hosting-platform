import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { rejectInvalidOrigin } from "@/lib/security";
import { markNotificationRead, unreadNotificationCount } from "@/lib/user-notifications";

const headers = { "Cache-Control": "private, no-store" };

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return Response.json({ message: "请先登录" }, { status: 401, headers });
  const id = z.uuid().safeParse((await context.params).id);
  if (!id.success || !(await markNotificationRead(user.id, id.data))) {
    return Response.json({ message: "消息不存在" }, { status: 404, headers });
  }
  return Response.json({ ok: true, unreadCount: await unreadNotificationCount(user.id) }, { headers });
}
