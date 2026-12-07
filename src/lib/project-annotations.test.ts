import { expect, it } from "vitest";
import { annotationAnchor, readAnnotationForm } from "@/lib/project-annotations";

it("rejects invalid coordinates from the preview frame", () => {
  expect(annotationAnchor.safeParse({
    page: "screen.html", frame: "", kind: "area", x: -1, y: 0, width: 10, height: 20,
  }).success).toBe(false);
});

it("detects an image by bytes and refuses a disguised file", async () => {
  function request(file: File) {
    const data = new FormData();
    data.set("annotation", JSON.stringify({ text: "确认样式", version: 1, anchor: { kind: "viewport", page: "", frame: "" } }));
    data.set("image", file);
    return new Request("https://manage.test", { method: "POST", body: data });
  }
  const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  expect((await readAnnotationForm(request(new File([bytes], "capture.png")))).image?.type).toBe("image/png");
  await expect(readAnnotationForm(request(new File(["<svg/>"], "capture.png", { type: "image/png" })))).rejects.toMatchObject({ status: 400 });
});
