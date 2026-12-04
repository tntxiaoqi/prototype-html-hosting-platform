import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { rejectInvalidOrigin } from "@/lib/security";
import { canManageTemplates } from "@/lib/template-types";
import { TemplateWriteError } from "@/lib/templates";

export async function authorizeTemplateMutation(request: Request) {
  const rejected = rejectInvalidOrigin(request);
  if (rejected) return { response: rejected };
  const user = await getCurrentUser();
  if (!user) return { response: Response.json({ message: "请先登录" }, { status: 401 }) };
  if (!canManageTemplates(user.role)) {
    return { response: Response.json({ message: "仅管理员可以管理模板" }, { status: 403 }) };
  }
  return { user };
}

export function templateWriteFailure(error: unknown, message: string) {
  if (error instanceof TemplateWriteError) {
    return Response.json({ message: error.message }, { status: error.status });
  }
  console.error(message, error);
  return Response.json({ message }, { status: 500 });
}
