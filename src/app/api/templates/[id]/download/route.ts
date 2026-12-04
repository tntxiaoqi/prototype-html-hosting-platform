import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { attachmentDisposition, createPrototypeZip, projectDownloadName } from "@/lib/project-download";
import { getTemplate, getTemplateAsset, getTemplateBundle, withTemplateFiles } from "@/lib/templates";

export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return Response.json({ message: "请先登录" }, { status: 401 });
  const { id } = await params;
  try {
    const files = await withTemplateFiles(id, async (template) => template.sourceKind === "html"
      ? { template, html: true as const, file: await getTemplateAsset(template, template.entryPath) }
      : { template, html: false as const, assets: await getTemplateBundle(template) });
    if (!files) return Response.json({ message: "模板不存在" }, { status: 404 });
    const { template, html } = files;
    const content = html ? files.file : await createPrototypeZip(files.assets);
    return new NextResponse(Buffer.from(content), {
      headers: {
        "Content-Type": html ? "text/html; charset=utf-8" : "application/zip",
        "Content-Disposition": attachmentDisposition(projectDownloadName(template)),
        "Content-Length": String(content.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  } catch (error) {
    if (!(await getTemplate(id))) return Response.json({ message: "模板不存在" }, { status: 404 });
    console.error("模板下载失败", id, error);
    return Response.json({ message: "模板下载失败，请稍后重试" }, { status: 500 });
  }
}
