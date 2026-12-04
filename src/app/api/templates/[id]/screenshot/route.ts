import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getTemplateScreenshot } from "@/lib/templates";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await getCurrentUser()) return Response.json({ message: "请先登录" }, { status: 401 });
  const { id } = await params;
  const version = new URL(request.url).searchParams.get("v");
  const image = await getTemplateScreenshot(id, version);
  if (!image) return new Response(null, { status: 404 });
  return new NextResponse(Buffer.from(image), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
