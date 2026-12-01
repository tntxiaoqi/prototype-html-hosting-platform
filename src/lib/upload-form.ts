import "server-only";

export async function readUploadForm(request: Request, maxBytes: number, tooLarge: () => Error, invalid: () => Error) {
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge();
  let bytes = 0;
  let oversized = false;
  const body = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        oversized = true;
        controller.error(tooLarge());
      } else {
        controller.enqueue(chunk);
      }
    },
  }));
  try {
    return await new Response(body, { headers: request.headers }).formData();
  } catch {
    if (oversized) throw tooLarge();
    throw invalid();
  }
}
