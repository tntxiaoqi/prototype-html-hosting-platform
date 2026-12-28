import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewProject } from "@/lib/project-permission";
import { getProjectByCode } from "@/lib/data";
import { getProjectAsset } from "@/lib/project-content";
import { getVersionProject } from "@/lib/version-history";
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
  const effectiveVersion = project.lockedVersion ?? project.currentVersion;
  const displayProject = effectiveVersion === project.currentVersion
    ? project
    : await getVersionProject(project, effectiveVersion);
  if (!displayProject) return new NextResponse("资源不存在", { status: 404 });
  try {
    const assetPath = asset.join("/");
    return prototypeAssetResponse(
      await getProjectAsset(displayProject, assetPath), assetPath, undefined, viewerAnnotationVersion(request, effectiveVersion),
      viewerAnnotationScope(project.id, user.id), "readonly",
    );
  } catch {
    return new NextResponse("资源不存在", { status: 404 });
  }
}
