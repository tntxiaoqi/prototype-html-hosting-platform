import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { listFollowedProjects } from "@/lib/project-follows";
import { errorResponse } from "@/lib/version-history";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return errorResponse("请先登录", 401);
  if (isDemoMode) return errorResponse("内存演示模式不支持关注原型", 409);

  return NextResponse.json(
    { projectIds: await listFollowedProjects(user) },
    { headers: { "cache-control": "private, no-store" } },
  );
}
