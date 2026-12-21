import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { runProjectTrashAction } from "@/lib/project-trash";
import { rejectInvalidOrigin } from "@/lib/security";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  if (await runProjectTrashAction(user, (await params).id, "restore") !== "ok") {
    return NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
