import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { canViewProject } from "@/lib/project-permission";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import { createProjectLockRequest, getProjectLockState, ProjectLockError } from "@/lib/project-locking";

const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({ targetVersion: z.number().int().positive() });

function errorResponse(error: unknown, status = 400) {
  return NextResponse.json({ message: error instanceof Error ? error.message : "锁定版本操作失败" }, { status, headers });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401, headers });
  const { id } = await context.params;
  const project = await getProjectById(id);
  if (!project || !(await canViewProject(user, project))) return NextResponse.json({ message: "原型不存在或无权查看" }, { status: 404, headers });
  const state = await getProjectLockState(id, user.id);
  return state ? NextResponse.json({ state }, { headers }) : NextResponse.json({ message: "原型不存在或无权查看" }, { status: 404, headers });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401, headers });
  const parsed = schema.safeParse(await readRequestJson(request));
  if (!parsed.success) return errorResponse("请选择有效的版本");
  const { id } = await context.params;
  try {
    const requestResult = await createProjectLockRequest(user, id, parsed.data.targetVersion);
    const state = await getProjectLockState(id, user.id);
    return NextResponse.json({ state, request: requestResult }, { headers });
  } catch (error) {
    return errorResponse(error, error instanceof ProjectLockError ? error.status : error instanceof Error && error.message.includes("无权") ? 403 : 400);
  }
}
