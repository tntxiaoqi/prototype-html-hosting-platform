import { NextResponse } from "next/server";
import { AnnotationError, deleteProjectAnnotation, listAnnotationMentionCandidates, listProjectAnnotations, readProjectAnnotationImage, restoreProjectAnnotation, saveProjectAnnotation } from "@/lib/project-annotations";
import { parseVersion } from "@/lib/version-history";
import { rejectInvalidOrigin } from "@/lib/security";
import { isTeamReviewManagementHost, teamReviewEnabled } from "@/lib/project-review";

type Context = { params: Promise<{ id: string; annotation?: string[] }> };
const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" };

async function handle(request: Request, { params }: Context) {
  const { id, annotation = [] } = await params;
  try {
    if (!isTeamReviewManagementHost(request.headers) || !teamReviewEnabled()) throw new AnnotationError("团队标注不可用", 404);
    if (request.method === "GET") {
      if (annotation.length === 1 && annotation[0] === "mention-candidates") {
        const search = new URL(request.url).searchParams.get("q") ?? "";
        return NextResponse.json({ candidates: await listAnnotationMentionCandidates(id, search) }, { headers });
      }
      if (annotation.length === 2 && annotation[1] === "image") {
        const image = await readProjectAnnotationImage(id, annotation[0]);
        return new Response(new Uint8Array(image.bytes), { headers: { ...headers, "content-type": image.type } });
      }
      if (!annotation.length) {
        const version = parseVersion(new URL(request.url).searchParams.get("version") ?? "");
        if (!version) throw new AnnotationError("版本无效", 400);
        return NextResponse.json({ annotations: await listProjectAnnotations(id, version) }, { headers });
      }
    } else {
      const originError = rejectInvalidOrigin(request);
      if (originError) return originError;
      if (request.method === "POST" && !annotation.length) {
        return NextResponse.json({ annotation: await saveProjectAnnotation(id, request) }, { status: 201, headers });
      }
      if (request.method === "POST" && annotation.length === 2 && annotation[1] === "restore") {
        return NextResponse.json({ annotation: await restoreProjectAnnotation(id, annotation[0]) }, { headers });
      }
      if (annotation.length === 1) {
        if (request.method === "PATCH") {
          return NextResponse.json({ annotation: await saveProjectAnnotation(id, request, annotation[0]) }, { headers });
        }
        if (request.method === "DELETE") {
          await deleteProjectAnnotation(id, annotation[0]);
          return new Response(null, { status: 204, headers });
        }
      }
    }
    throw new AnnotationError("标注接口不存在", 404);
  } catch (error) {
    if (!(error instanceof AnnotationError)) console.error("团队标注请求失败", error instanceof Error ? error.message : error);
    return NextResponse.json({
      message: error instanceof AnnotationError ? error.message : "暂时无法处理团队标注，请重试",
    }, { status: error instanceof AnnotationError ? error.status : 500, headers });
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
