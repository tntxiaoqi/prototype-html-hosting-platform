import { authorizeTemplateMutation, templateWriteFailure } from "@/lib/template-api";
import { parseTemplateUpload, readTemplateUploadForm } from "@/lib/template-upload";
import { getTemplate, replaceTemplateFile } from "@/lib/templates";

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeTemplateMutation(request);
  if (auth.response) return auth.response;
  const { id } = await params;
  try {
    if (!await getTemplate(id)) return Response.json({ message: "模板不存在" }, { status: 404 });
    const upload = await parseTemplateUpload(await readTemplateUploadForm(request));
    const template = await replaceTemplateFile(auth.user, id, upload);
    return template ? Response.json({ template }) : Response.json({ message: "模板不存在" }, { status: 404 });
  } catch (error) {
    return templateWriteFailure(error, "模板文件更新失败，请稍后重试");
  }
}
