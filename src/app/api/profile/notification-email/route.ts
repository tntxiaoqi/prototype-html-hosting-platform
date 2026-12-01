import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { emailAddress } from "@/lib/email-address";
import { isDemoMode } from "@/lib/env";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";

const payload = z.object({
  email: z.string().trim().pipe(z.union([z.literal(""), emailAddress])).nullable(),
});
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function PATCH(request: Request) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return Response.json({ message: "请先登录" }, { status: 401, headers: privateHeaders });
  if (isDemoMode) return Response.json({ message: "演示模式暂不支持邮件通知" }, { status: 409, headers: privateHeaders });

  const body = payload.safeParse(await readRequestJson(request));
  if (!body.success) return Response.json({ message: "请输入有效的邮箱地址" }, { status: 400, headers: privateHeaders });

  const entered = body.data.email;
  const separator = entered?.lastIndexOf("@") ?? -1;
  const email = entered ? entered.slice(0, separator + 1) + entered.slice(separator + 1).toLowerCase() : null;
  const { rows } = await query<{ notification_email: string | null }>(
    `update users
        set notification_email_changed_at = case when notification_email is distinct from $2 then clock_timestamp() else notification_email_changed_at end,
            notification_email = $2
      where id = $1 and status = 'active' and not must_change_password
      returning notification_email`,
    [user.id, email],
  );
  if (!rows[0]) return Response.json({ message: "请重新登录" }, { status: 401, headers: privateHeaders });
  return Response.json({ email: rows[0].notification_email }, { headers: privateHeaders });
}
