import { withDocumentRequest } from "@/lib/project-document-api";
import { documentImagePath } from "@/lib/project-document-image-path";
import { readDocumentImageUpload } from "@/lib/project-document-images";
import { saveImageForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string }> };

export function POST(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id: projectId } = await params;
    const id = await saveImageForActor(actor, projectId, await readDocumentImageUpload(request));
    return { url: documentImagePath(projectId, id) };
  });
}
