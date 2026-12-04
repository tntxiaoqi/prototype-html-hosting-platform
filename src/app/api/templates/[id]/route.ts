import { z } from "zod";
import { authorizeTemplateMutation, templateWriteFailure } from "@/lib/template-api";
import { deleteTemplate, editTemplate } from "@/lib/templates";

const editFields = z.object({ name: z.string().trim().min(1).max(80), description: z.string().trim().max(500) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeTemplateMutation(request);
  if (auth.response) return auth.response;
  const { id } = await params;
  const fields = editFields.safeParse(await request.json().catch(() => null));
  if (!fields.success) {
    return Response.json({ message: "模板名称需为 1 到 80 个字符，简介最多 500 个字符" }, { status: 400 });
  }
  try {
    const template = await editTemplate(auth.user, id, fields.data);
    return template ? Response.json({ template }) : Response.json({ message: "模板不存在" }, { status: 404 });
  } catch (error) {
    return templateWriteFailure(error, "模板编辑失败，请稍后重试");
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeTemplateMutation(request);
  if (auth.response) return auth.response;
  const { id } = await params;
  try {
    if (await deleteTemplate(auth.user, id)) return new Response(null, { status: 204 });
    return Response.json({ message: "模板不存在" }, { status: 404 });
  } catch (error) {
    return templateWriteFailure(error, "模板删除失败，请稍后重试");
  }
}
