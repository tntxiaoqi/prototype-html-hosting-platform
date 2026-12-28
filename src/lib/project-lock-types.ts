import type { UserProfile } from "@/lib/types";

export type LockRequestStatus = "pending" | "completed" | "cancelled" | "rejected";
export type LockNotificationKind = "lock_request" | "lock_succeeded" | "lock_rejected";

export interface ProjectResponsible {
  id: string;
  name: string;
  account: string;
  departmentId: string;
  departmentName: string;
}

export interface LockConfirmation {
  userId: string;
  userName: string;
  status: "pending" | "confirmed" | "rejected";
  confirmedAt: string | null;
}

export interface ProjectLockRequest {
  id: string;
  projectId: string;
  projectName?: string;
  targetVersion: number;
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
  status: LockRequestStatus;
  completedAt: string | null;
  cancelledAt: string | null;
  rejectionReason?: string | null;
  confirmations: LockConfirmation[];
}

export interface ProjectLockState {
  projectId: string;
  currentVersion: number;
  lockedVersion: number | null;
  effectiveVersion: number;
  responsibles: ProjectResponsible[];
  pendingRequest: ProjectLockRequest | null;
  myConfirmation: "pending" | "confirmed" | "rejected" | null;
}

export function responsibleFromUser(user: UserProfile): ProjectResponsible {
  return {
    id: user.id,
    name: user.name,
    account: user.account,
    departmentId: user.departmentId,
    departmentName: user.departmentName,
  };
}
