import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewProject } from "@/lib/project-permission";
import { getProjectByCode } from "@/lib/data";
import { projectReviewPath, urlUnderBase, withBasePath } from "@/lib/app-path";
import { env } from "@/lib/env";
import { getProjectHtml, recordProjectVisit } from "@/lib/project-content";
import { readPrototypePrd } from "@/lib/prototype-prd";
import { getVersionProject } from "@/lib/version-history";
import { prototypeHtmlResponse, redirectToLogin, viewerAnnotationScope, viewerAnnotationVersion, viewerMessagePage } from "@/lib/viewer-response";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return redirectToLogin(request.url);
  const { code } = await context.params;
  const project = await getProjectByCode(code, "public");
  if (!project) {
    return viewerMessagePage({ title: "原型不存在", message: "链接无效或原型已被删除。", code: 404 });
  }
  if (!project.isPublic && !await canViewProject(user, project)) {
    return viewerMessagePage({ title: "原型未公开", message: "该原型当前未在公开广场开放。", code: 403 });
  }
  const effectiveVersion = project.lockedVersion ?? project.currentVersion;
  const displayProject = effectiveVersion === project.currentVersion
    ? project
    : await getVersionProject(project, effectiveVersion);
  if (!displayProject) return viewerMessagePage({ title: "原型版本不存在", message: "锁定版本文件不可用。", code: 404 });
  const html = await getProjectHtml(displayProject);
  const capture = request.headers.get("x-prototype-preview-capture") === "1";
  const documentNavigation = !request.headers.has("sec-fetch-dest") || request.headers.get("sec-fetch-dest") === "document";
  const hasPrd = readPrototypePrd(html) !== null;
  if (!capture && documentNavigation && hasPrd && await canViewProject(user, project)) {
    return NextResponse.redirect(urlUnderBase(env.manageUrl, projectReviewPath(project.id)));
  }
  const accessType = user.id === project.ownerId ? "owner" : user.role === "user" ? "public" : "admin";
  if (!capture) {
    await recordProjectVisit(project, user.id, null, accessType);
  }
  return prototypeHtmlResponse(html, {
    basePath: withBasePath(`/project/${encodeURIComponent(code)}/`),
    annotationVersion: viewerAnnotationVersion(request, effectiveVersion),
    annotationScope: viewerAnnotationScope(project.id, user.id),
    prdMode: hasPrd ? "readonly" : undefined,
    knownPrd: hasPrd,
  });
}
