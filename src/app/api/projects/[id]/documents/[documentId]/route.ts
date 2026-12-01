import { readDocumentRequest, withDocumentRequest } from "@/lib/project-document-api";
import { deleteDocumentForActor, getDocumentForActor, saveDocumentForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string; documentId: string }> };

export function GET(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId } = await params;
    return getDocumentForActor(actor, documentId, id);
  });
}

export function PATCH(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id: projectId, documentId } = await params;
    return saveDocumentForActor(actor, { ...await readDocumentRequest(request), projectId, documentId });
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId } = await params;
    return deleteDocumentForActor(actor, id, documentId);
  });
}
