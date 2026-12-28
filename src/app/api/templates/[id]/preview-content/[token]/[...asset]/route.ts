import { isTemplateAssetSegment } from "@/lib/template-asset-path";
import { getTemplatePreviewBundleId, templatePreviewHeaders } from "@/lib/template-preview";
import { getTemplateAsset, withTemplateFiles } from "@/lib/templates";
import { prototypeAssetResponse } from "@/lib/viewer-response";

function notFound() {
  return new Response("模板或资源不存在，请重新打开模板预览。", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; token: string; asset: string[] }> },
) {
  const { id, token, asset } = await params;
  const bundleId = getTemplatePreviewBundleId(id, token);
  if (!bundleId || asset.some((part) => !isTemplateAssetSegment(part))) return notFound();

  const assetPath = asset.join("/");
  try {
    const content = await withTemplateFiles(id, (template) => template.bundleId === bundleId
      ? getTemplateAsset(template, assetPath) : Promise.resolve(null));
    if (!content) return notFound();
    const response = prototypeAssetResponse(content, assetPath, undefined, undefined, undefined, "readonly");
    for (const [name, value] of Object.entries(templatePreviewHeaders(request, id, token))) {
      response.headers.set(name, value);
    }
    return response;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code !== "ENOENT" && error.code !== "ENOTDIR") {
      console.error("模板预览资源读取失败", id, error);
    }
    return notFound();
  }
}
