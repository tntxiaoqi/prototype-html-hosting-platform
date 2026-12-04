import { withDocumentRequest } from "@/lib/project-document-api";
import { manageDocumentShare, readDocumentShareInput } from "@/lib/project-document-shares";

type Context = { params: Promise<{ id: string; documentId: string }> };

export function GET(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId } = await params;
    return manageDocumentShare(actor, id, documentId);
  });
}

export function PATCH(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId } = await params;
    return manageDocumentShare(actor, id, documentId, await readDocumentShareInput(request));
  });
}
