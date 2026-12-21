import { getCurrentUser } from "@/lib/auth";
import { runProjectTrashAction } from "@/lib/project-trash";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ message: "请先登录" }, { status: 401 });
  const result = await runProjectTrashAction(user, (await params).id, "check");
  if (result === "unavailable") {
    return Response.json({ message: "原型不存在或无权操作" }, { status: 404 });
  }
  return Response.json({ canDelete: result === "ok" }, { headers: { "Cache-Control": "private, no-store" } });
}
