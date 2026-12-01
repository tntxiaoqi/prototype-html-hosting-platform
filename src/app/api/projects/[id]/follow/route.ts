import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { projectFollowStatus } from "@/lib/project-follows";
import { rejectInvalidOrigin } from "@/lib/security";
import { errorResponse } from "@/lib/version-history";

type Context = { params: Promise<{ id: string }> };

async function followResponse(context: Context, following?: boolean) {
  const user = await getCurrentUser();
  if (!user) return errorResponse("请先登录", 401);
  if (isDemoMode) return errorResponse("内存演示模式不支持关注原型", 409);

  const { id } = await context.params;
  const projectId = z.uuid().safeParse(id);
  if (!projectId.success) return errorResponse("原型不存在或无权查看", 404);
  const result = await projectFollowStatus(user.id, projectId.data, following);
  if (result === null) return errorResponse("原型不存在或无权查看", 404);
  return NextResponse.json({ following: result }, { headers: { "cache-control": "private, no-store" } });
}

export async function GET(_request: Request, context: Context) {
  return followResponse(context);
}

export async function PUT(request: Request, context: Context) {
  const originError = rejectInvalidOrigin(request);
  return originError ?? followResponse(context, true);
}

export async function DELETE(request: Request, context: Context) {
  const originError = rejectInvalidOrigin(request);
  return originError ?? followResponse(context, false);
}
