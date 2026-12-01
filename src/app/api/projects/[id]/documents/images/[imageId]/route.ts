import { withDocumentRequest } from "@/lib/project-document-api";
import { getImageForActor } from "@/lib/project-documents";

type Context = { params: Promise<{ id: string; imageId: string }> };

export function GET(request: Request, { params }: Context) {
  return withDocumentRequest(request, async (actor) => {
    const { id, imageId } = await params;
    const image = await getImageForActor(actor, id, imageId);
    return new Response(Uint8Array.from(image.bytes), {
      headers: {
        "content-type": image.mimeType,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "same-origin",
      },
    });
  });
}
