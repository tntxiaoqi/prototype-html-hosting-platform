import { z } from "zod";

export const maxProjectTags = 20;
export const maxProjectTagLength = 32;

export function projectTagKey(value: string) {
  return value.trim().normalize("NFC").replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export function isProjectTag(value: string) {
  return value.length > 0 && Array.from(value).length <= maxProjectTagLength && !/[\p{Cc}\p{Cs}]/u.test(value);
}

export const projectTagsSchema = z.array(z.string().max(256)).max(maxProjectTags)
  .transform((values) => [...new Set(values.map(projectTagKey))])
  .refine((values) => values.every(isProjectTag), "标签须为 1 至 32 个字符");

export function mergeProjectTagEdits(current: string[], previous: string[], edited: string[]) {
  const removed = new Set(previous.filter((tag) => !edited.includes(tag)));
  const added = edited.filter((tag) => !previous.includes(tag));
  return [...new Set([...current.filter((tag) => !removed.has(tag)), ...added])];
}

export function collectProjectTags(projects: ReadonlyArray<{ tags?: string[] }>) {
  return [...new Set(projects.flatMap((project) => project.tags ?? []))]
    .sort((first, second) => first.localeCompare(second, "zh-CN"));
}
