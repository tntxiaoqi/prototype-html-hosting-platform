import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createProjectPublication } from "@/lib/project-publication";
import { readPrototypeUpload } from "@/lib/prototype-upload";
import { rejectInvalidOrigin } from "@/lib/security";

export const maxDuration = 60;

export async function POST(request: Request) {
  const originError = rejectInvalidOrigin(request);
  if (originError) return originError;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch (error) {
    console.error("上传表单解析失败", error);
    return NextResponse.json(
      { message: "上传内容解析失败，请重新选择文件后再试" },
      { status: 400 },
    );
  }
  try {
    const { project } = await createProjectPublication(user, form, await readPrototypeUpload(form));
    return NextResponse.json({ project });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "原型创建失败" }, { status: 400 });
  }
}
