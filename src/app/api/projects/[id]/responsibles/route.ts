import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById, listDepartments } from "@/lib/data";
import { canManageProject, canViewProject } from "@/lib/project-permission";
import { readRequestJson } from "@/lib/request-json";
import { rejectInvalidOrigin } from "@/lib/security";
import {
  getProjectLockState,
  listProjectResponsibleCandidates,
  ProjectLockError,
  setProjectResponsibles,
} from "@/lib/project-locking";

const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({ userIds: z.array(z.string().min(1)).max(200) });

function errorResponse(error: unknown, status = 400) {
  return NextResponse.json({ message: error instanceof Error ? error.message : "负责人设置失败" }, { status, headers });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401, headers });
  const { id } = await context.params;
  const project = await getProjectById(id);
  if (!project || !(await canViewProject(user, project))) return NextResponse.json({ message: "原型不存在或无权查看" }, { status: 404, headers });
  const state = await getProjectLockState(id, user.id);
  if (!state) return NextResponse.json({ message: "原型不存在或无权查看" }, { status: 404, headers });
  const canManage = await canManageProject(user, project);
  return NextResponse.json({
    state,
    candidates: canManage ? await listProjectResponsibleCandidates() : [],
    departments: canManage ? await listDepartments() : [],
  }, { headers });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401, headers });
  const parsed = schema.safeParse(await readRequestJson(request));
  if (!parsed.success) return errorResponse("负责人列表无效");
  const { id } = await context.params;
  try {
    const state = await setProjectResponsibles(user, id, parsed.data.userIds);
    if (!state) return NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404, headers });
    return NextResponse.json({ state }, { headers });
  } catch (error) {
    return errorResponse(error, error instanceof ProjectLockError ? error.status : error instanceof Error && error.message.includes("无权") ? 403 : 400);
  }
}
