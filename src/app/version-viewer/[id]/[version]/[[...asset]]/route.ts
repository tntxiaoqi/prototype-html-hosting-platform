import { NextResponse } from "next/server";
import { withBasePath } from "@/lib/app-path";
import { getProjectAsset, getProjectHtml } from "@/lib/project-content";
import { isPrototypeEntryName } from "@/lib/prototype-entry";
import { authorizeVersionHistory, getVersionProject, parseVersion, versionViewerPath } from "@/lib/version-history";
import { prototypeAssetResponse, prototypeHtmlResponse, viewerAnnotationScope, viewerAnnotationVersion } from "@/lib/viewer-response";
import { teamReviewEnabled } from "@/lib/project-review";

function notFound() {
  return new NextResponse("版本或资源不存在", { status: 404, headers: { "cache-control": "private, no-store" } });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; version: string; asset?: string[] }> },
) {
  const { id, version: rawVersion, asset } = await context.params;
  const version = parseVersion(rawVersion);
  if (!version) return notFound();
  const access = await authorizeVersionHistory(id);
  if (access.response) return notFound();
  const project = await getVersionProject(access.project, version);
  if (!project) return notFound();

  try {
    const annotationScope = viewerAnnotationScope(project.id, access.actorId);
    const teamReviewBridge = request.headers.get("x-prototype-preview-capture") !== "1" && teamReviewEnabled();
    if (!asset?.length) {
      return prototypeHtmlResponse(await getProjectHtml(project), {
        basePath: withBasePath(versionViewerPath(id, version)),
        forceBase: true,
        annotationVersion: viewerAnnotationVersion(request, version),
        annotationScope,
        teamReviewBridge,
        prdMode: new URL(request.url).searchParams.get("prd") === "managed" && version === access.project.currentVersion
          ? "managed" : "readonly",
      });
    }
    if (!isPrototypeEntryName(project.htmlPath) || asset.some((part) =>
      !part || part === "." || part === ".." || /[:/\\\u0000]/.test(part))) return notFound();
    const assetPath = asset.join("/");
    if (/\.html?$/i.test(assetPath)) {
      const directory = asset.slice(0, -1).map(encodeURIComponent).join("/");
      return prototypeHtmlResponse(new TextDecoder().decode(await getProjectAsset(project, assetPath)), {
        basePath: withBasePath(versionViewerPath(id, version) + directory),
        forceBase: true,
        annotationVersion: viewerAnnotationVersion(request, version),
        annotationScope,
        teamReviewBridge,
        prdMode: "readonly",
      });
    }
    return prototypeAssetResponse(await getProjectAsset(project, assetPath), assetPath);
  } catch {
    return notFound();
  }
}
