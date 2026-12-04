import { z } from "zod";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpDocumentFailure } from "@/lib/mcp-document-api";
import { parseDocumentVersion } from "@/lib/project-document-api";
import { getVersionImageForActor } from "@/lib/project-documents";

const identifiers = z.object({ id: z.uuid(), imageId: z.uuid() });

export async function GET(request: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  const access = await authenticateMcp(request);
  if (access.response) return access.response;
  const parsed = identifiers.safeParse(await params);
  if (!parsed.success) return mcpJson({ message: "图片不存在", code: "DOCUMENT_IMAGE_NOT_FOUND" }, 404);
  try {
    const version = parseDocumentVersion(new URL(request.url).searchParams.get("version") ?? "");
    const documentId = parsed.data.id.toLowerCase();
    const imageId = parsed.data.imageId.toLowerCase();
    const image = await getVersionImageForActor(access.actor, documentId, version, imageId);
    return mcpJson({ documentId, version, imageId, mimeType: image.mimeType, data: image.bytes.toString("base64") });
  } catch (error) {
    return mcpDocumentFailure(error);
  }
}
