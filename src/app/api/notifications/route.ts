import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import { listUserNotifications, markAllNotificationsRead, unreadNotificationCount } from "@/lib/user-notifications";

const headers = { "Cache-Control": "private, no-store" };
const listOptions = z.object({
  limit: z.coerce.number().int().min(0).max(100).default(50),
  cursor: z.uuid().nullable(),
});

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ message: "请先登录" }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const options = listOptions.safeParse({ limit: params.get("limit") ?? undefined, cursor: params.get("cursor") });
  if (!options.success) return Response.json({ message: "分页参数无效" }, { status: 400, headers });
  if (isDemoMode) return Response.json({ notifications: [], unreadCount: 0, nextCursor: null }, { headers });
  const { limit, cursor } = options.data;
  if (!limit) return Response.json({ notifications: [], unreadCount: await unreadNotificationCount(user.id), nextCursor: null }, { headers });
  return Response.json(await listUserNotifications(user.id, limit, cursor), { headers });
}

export async function PATCH(request: Request) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return Response.json({ message: "请先登录" }, { status: 401, headers });
  const body = z.object({ all: z.literal(true) }).safeParse(await readRequestJson(request));
  if (!body.success) return Response.json({ message: "请求参数无效" }, { status: 400, headers });
  if (!isDemoMode) await markAllNotificationsRead(user.id);
  return Response.json({ ok: true, unreadCount: isDemoMode ? 0 : await unreadNotificationCount(user.id) }, { headers });
}
