import { z } from "zod";
import { documentFormats, documentKinds } from "./project-document-types";

export const mcpPageFields = {
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).max(2_147_483_547).optional(),
};
const searchText = z.string().trim().min(1).max(160).optional();

export const mcpPrototypeFilters = {
  ...mcpPageFields, query: searchText, department: searchText, tag: searchText,
};

export const mcpDocumentFilters = {
  ...mcpPageFields, query: searchText, kind: z.enum(documentKinds).optional(), format: z.enum(documentFormats).optional(),
};

export function mcpSearchParams(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  return {
    ...params,
    limit: params.limit === undefined ? undefined : Number(params.limit),
    offset: params.offset === undefined ? undefined : Number(params.offset),
  };
}

export function mcpPage<T>(items: T[], offset: number, limit: number) {
  return { items: items.slice(0, limit), nextOffset: items.length > limit ? offset + limit : null };
}
