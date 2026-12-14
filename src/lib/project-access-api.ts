import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { AccessError } from "@/lib/project-access";
import { rejectInvalidOrigin } from "@/lib/security";
import type { UserProfile } from "@/lib/types";

export const accessReason = z.string().trim().max(200, "理由最多 200 字").default("");

export async function accessApi(request: Request, id: string, work: (user: UserProfile) => Promise<unknown>) {
  if (request.method !== "GET") {
    const rejected = rejectInvalidOrigin(request);
    if (rejected) return rejected;
  }
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const user = await getCurrentUser();
    if (!user) throw new AccessError("请先登录", 401);
    if (!isDemoMode && !z.uuid().safeParse(id).success) throw new AccessError();
    return Response.json(await work(user), { headers });
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    return Response.json({ message: error.message }, { status: error.status, headers });
  }
}
