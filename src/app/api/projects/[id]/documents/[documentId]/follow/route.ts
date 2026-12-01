import { withDocumentRequest } from "@/lib/project-document-api";
import { followDocumentForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string; documentId: string }> };

export function PUT(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId } = await params;
    return followDocumentForActor(actor, id, documentId, true);
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId } = await params;
    return followDocumentForActor(actor, id, documentId, false);
  });
}
