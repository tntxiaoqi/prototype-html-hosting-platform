import { z } from "zod";

const location = { page: z.string().max(1500), frame: z.string().max(1000) };
const coordinate = z.number().finite().min(0).max(1_000_000);
export const annotationAnchor = z.discriminatedUnion("kind", [
  z.object({ ...location, kind: z.literal("viewport") }),
  z.object({ ...location, kind: z.literal("area"), x: coordinate, y: coordinate, width: coordinate.positive(), height: coordinate.positive() }),
  z.object({
    ...location, kind: z.literal("element"), tag: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
    selector: z.string().min(1).max(2000), id: z.string().max(300), testId: z.string().max(300), label: z.string().max(160),
    context: z.object({
      size: z.string().max(80), position: z.string().max(80), viewport: z.string().max(80),
      styles: z.array(z.string().max(220)).max(10), nearby: z.array(z.string().max(180)).max(4),
    }).optional(),
  }),
]);

export type AnnotationAnchor = z.infer<typeof annotationAnchor>;
export const maxAnnotationImageBytes = 10 * 1024 * 1024;

export const annotationMention = z.object({
  userId: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  start: z.number().int().min(0).max(5000),
  end: z.number().int().min(1).max(5000),
});
export type AnnotationMention = z.infer<typeof annotationMention>;

export interface ProjectAnnotation {
  id: string;
  number: number;
  version: number;
  mode: "text" | "image";
  anchor: AnnotationAnchor;
  title: string;
  text: string;
  mentions: AnnotationMention[];
  imageUrl: string | null;
  authorName: string;
  canEdit: boolean;
  revision: number;
}
