import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { isDemoMode } from "@/lib/env";
import { canViewProject } from "@/lib/project-permission";
import { projectShareSettings } from "@/lib/share-details";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401 });

  const { id } = await context.params;
  const project = isDemoMode || z.uuid().safeParse(id).success ? await getProjectById(id) : null;
  if (!project || !(await canViewProject(user, project))) {
    return NextResponse.json({ message: "原型不存在或无权操作" }, { status: 404 });
  }
  return NextResponse.json({ share: projectShareSettings(project) }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
