import { expect, it } from "vitest";
import { documentImagePath } from "@/lib/project-document-image-path";
import { readDocumentImageUpload, referencedDocumentImages } from "@/lib/project-document-images";

const imageId = "f714c7a2-34a3-437c-8300-8c4a39505934";
const url = documentImagePath("project-1", imageId);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVo0AAAAASUVORK5CYII=", "base64");

function upload(bytes: Uint8Array<ArrayBuffer>, type: string) {
  const form = new FormData();
  form.set("file", new File([bytes], "fixture.png", { type }));
  return new Request("http://localhost", { method: "POST", body: form });
}

it("detects image types from bytes and rejects disguised uploads", async () => {
  await expect(readDocumentImageUpload(upload(Uint8Array.from(png), "application/octet-stream")))
    .resolves.toMatchObject({ mimeType: "image/png", bytes: png });
  await expect(readDocumentImageUpload(upload(new TextEncoder().encode("<svg/>"), "image/png")))
    .rejects.toMatchObject({ code: "INVALID_DOCUMENT_IMAGE" });
});

it("counts Markdown images and image references, ignores code, and rejects cross-project paths", () => {
  const markdown = `![uploaded](${url})\n\n![reference][photo]\n\n[photo]: ${url}\n\n![external](https://example.com/image.png)`;
  expect(referencedDocumentImages(markdown, "project-1")).toEqual([imageId]);
  expect(referencedDocumentImages(`\`![code](${url})\``, "project-1")).toEqual([]);
  expect(() => referencedDocumentImages(markdown, "project-2")).toThrow(/当前原型/);
});
