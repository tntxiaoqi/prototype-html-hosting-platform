import type { PrototypeProject } from "@/lib/types";

export type AccessStatus = "pending" | "approved" | "rejected" | "revoked";
export type AccessAction = "approve" | "reject" | "revoke";
export type AccessNotificationKind = "access_request" | "access_approved" | "access_rejected" | "access_revoked";

export interface AccessRequest {
  id: string;
  projectId: string;
  projectName: string;
  requesterId: string;
  requesterName: string;
  departmentName: string;
  reason: string;
  status: AccessStatus;
  createdAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  revokedByName: string | null;
  revokedAt: string | null;
}

export type AccessDetail = AccessRequest & { canManage: boolean; openUrl?: string };

export type DirectorySummary = Pick<PrototypeProject,
  "id" | "name" | "ownerName" | "departmentId" | "departmentName" | "collaborationDepartmentIds" |
  "tags" | "updatedAt" | "previewUrl" | "previewStatus" | "isPublic" | "categoryName" | "visitCount"
>;
export type LockedProject = DirectorySummary & {
  locked: true;
  requestStatus: Exclude<AccessStatus, "approved"> | null;
  requestId: string | null;
};
export type DirectoryProject = LockedProject | (PrototypeProject & { locked?: false });
