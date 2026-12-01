import { parseDocumentVersion, withDocumentRequest } from "@/lib/project-document-api";
import { deleteDocumentForActor, getDocumentForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string; documentId: string; version: string }> };

export function GET(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId, version } = await params;
    return getDocumentForActor(actor, documentId, id, parseDocumentVersion(version));
  });
}

export function DELETE(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, documentId, version } = await params;
    return deleteDocumentForActor(actor, id, documentId, parseDocumentVersion(version));
  });
}
