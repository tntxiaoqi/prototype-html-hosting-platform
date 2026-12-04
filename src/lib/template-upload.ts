import "server-only";

import { readPrototypeUpload } from "@/lib/prototype-upload";
import { getPlatformStorageBudget } from "@/lib/storage-budget";
import { isTemplateAssetSegment } from "@/lib/template-asset-path";
import { TEMPLATE_MAX_FILE_BYTES } from "@/lib/template-types";
import { TemplateWriteError } from "@/lib/templates";
import { readUploadForm } from "@/lib/upload-form";

const maxRequestSize = 52 * 1024 * 1024;
const tooLarge = () => new TemplateWriteError("模板文件和解压后的内容最多支持 50 MiB", 413);

export function readTemplateUploadForm(request: Request) {
  return readUploadForm(request, maxRequestSize, tooLarge,
    () => new TemplateWriteError("上传内容解析失败，请重新选择文件后再试", 400));
}

export async function parseTemplateUpload(form: FormData) {
  const inputSize = [...form.getAll("file"), ...form.getAll("files")].reduce(
    (total, part) => total + (part instanceof File ? part.size : 0), 0,
  );
  if (inputSize > TEMPLATE_MAX_FILE_BYTES) throw tooLarge();

  const { uploadAvailableBytes } = await getPlatformStorageBudget();
  const noStorage = () => new TemplateWriteError("模板内容超过平台可用存储空间", 413);
  if (uploadAvailableBytes <= 0) throw noStorage();
  let upload;
  try {
    upload = await readPrototypeUpload(form, Math.min(uploadAvailableBytes, TEMPLATE_MAX_FILE_BYTES),
      uploadAvailableBytes < TEMPLATE_MAX_FILE_BYTES ? noStorage : tooLarge);
  } catch (error) {
    if (error instanceof TemplateWriteError) throw error;
    throw new TemplateWriteError(error instanceof Error ? error.message : "模板文件无效", 400);
  }
  const paths = new Set(upload.assets.map(({ path }) => path.toLowerCase()));
  for (const asset of upload.assets) {
    const segments = asset.path.split("/");
    if (segments.some((segment, index) => !isTemplateAssetSegment(segment)
      || (index < segments.length - 1 && paths.has(segments.slice(0, index + 1).join("/").toLowerCase())))) {
      throw new TemplateWriteError("模板包中有不支持或冲突的文件路径", 400);
    }
  }
  if (upload.sourceKind === "zip" && form.get("sourceKind") === "folder") upload.sourceKind = "folder";
  return upload;
}
