import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewProject } from "@/lib/project-permission";
import { getProjectByCode } from "@/lib/data";
import { getProjectAsset } from "@/lib/project-content";
import { prototypeAssetResponse, redirectToLogin, viewerAnnotationScope, viewerAnnotationVersion } from "@/lib/viewer-response";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string; asset: string[] }> },
) {
  const user = await getCurrentUser();
  if (!user) return redirectToLogin(request.url);
  const { code, asset } = await context.params;
  const project = await getProjectByCode(code, "public");
  if (!project) return new NextResponse("资源不存在", { status: 404 });
  if (!project.isPublic && !await canViewProject(user, project)) return new NextResponse("无权访问", { status: 403 });
  try {
    const assetPath = asset.join("/");
    return prototypeAssetResponse(
      await getProjectAsset(project, assetPath), assetPath, undefined, viewerAnnotationVersion(request, project.currentVersion),
      viewerAnnotationScope(project.id, user.id),
    );
  } catch {
    return new NextResponse("资源不存在", { status: 404 });
  }
}
