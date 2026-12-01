import { readDocumentRequest, withDocumentRequest } from "@/lib/project-document-api";
import { listDocumentsForActor, saveDocumentForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => listDocumentsForActor(actor, (await params).id));
}

export function POST(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id: projectId } = await params;
    return saveDocumentForActor(actor, { ...await readDocumentRequest(request), projectId });
  });
}
