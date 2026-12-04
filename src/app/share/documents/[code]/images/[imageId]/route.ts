import { getSharedDocumentImage } from "@/lib/project-document-shares";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string; imageId: string }> }) {
  const { code, imageId } = await params;
  const image = await getSharedDocumentImage(code, imageId);
  const headers = { "cache-control": "private, no-store" };
  if (!image) return new Response(null, { status: 404, headers });
  return new Response(Uint8Array.from(image.bytes), {
    headers: {
      ...headers,
      "content-type": image.mimeType,
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    },
  });
}
