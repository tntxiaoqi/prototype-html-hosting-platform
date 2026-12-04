import { z } from "zod";
import { authorizeTemplateMutation, templateWriteFailure } from "@/lib/template-api";
import { parseTemplateUpload, readTemplateUploadForm } from "@/lib/template-upload";
import { createTemplate, TemplateWriteError } from "@/lib/templates";

export const maxDuration = 60;

const fields = z.object({ name: z.string().trim().max(80), description: z.string().trim().max(500) });

export async function POST(request: Request) {
  const auth = await authorizeTemplateMutation(request);
  if (auth.response) return auth.response;

  try {
    const form = await readTemplateUploadForm(request);
    const parsed = fields.safeParse({ name: form.get("name") ?? "", description: form.get("description") ?? "" });
    if (!parsed.success) {
      throw new TemplateWriteError("模板名称最多 80 个字符，简介最多 500 个字符", 400);
    }
    const upload = await parseTemplateUpload(form);
    const template = await createTemplate(auth.user, parsed.data, upload);
    return Response.json({ template }, { status: 201 });
  } catch (error) {
    return templateWriteFailure(error, "模板上传失败，请稍后重试");
  }
}
