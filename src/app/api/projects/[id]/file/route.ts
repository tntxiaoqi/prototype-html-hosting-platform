import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { PublicationError } from "@/lib/mcp-publication";
import { canManageProject } from "@/lib/project-permission";
import { updateProjectPublication } from "@/lib/project-publication";
import { readPrototypeUpload } from "@/lib/prototype-upload";
import { rejectInvalidOrigin } from "@/lib/security";

export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });
  const { id } = await context.params;
  const project = await getProjectById(id);
  if (!project || !(await canManageProject(user, project))) {
    return NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch (error) {
    console.error("更新原型表单解析失败", error);
    return NextResponse.json(
      { message: "上传内容解析失败，请重新选择文件后再试" },
      { status: 400 },
    );
  }
  try {
    const { project: updated } = await updateProjectPublication(user, project, form, await readPrototypeUpload(form));
    return NextResponse.json({ project: updated });
  } catch (error) {
    if (error instanceof PublicationError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: error instanceof Error ? error.message : "原型更新失败" }, { status: 400 });
  }
}
