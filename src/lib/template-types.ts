import type { PrototypeUpload } from "@/lib/prototype-upload";
import type { UserRole } from "@/lib/types";

export const TEMPLATE_MAX_FILE_BYTES = 50 * 1024 * 1024;

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  sourceKind: PrototypeUpload["sourceKind"];
  sourceName: string;
  fileSize: number;
  createdAt: string;
  updatedAt: string;
  previewStatus: "pending" | "ready" | "failed";
  previewUrl: string | null;
}

export function canManageTemplates(role: UserRole) {
  return role === "admin" || role === "super_admin";
}
