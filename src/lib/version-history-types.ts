import type { AiProvider } from "@/lib/ai-assistant-providers";
import type { ProjectLockState } from "@/lib/project-lock-types";

export interface VersionReport {
  rows: {
    page: string;
    changeType: string;
    before: string;
    after: string;
    verification: string;
    evidence: string[];
  }[];
  needsVerification: boolean;
}

export type VersionAnalysisStatus =
  | "initial" | "disabled" | "unconfigured" | "queued" | "running" | "completed" | "failed";

export interface ProjectVersionSummary {
  version: number;
  uploadedAt: string;
  uploadedBy: string;
  viewerUrl: string;
  reviewUrl?: string;
  status: VersionAnalysisStatus;
  report: VersionReport | null;
  error: string | null;
}

export interface ProjectVersionHistory {
  projectName: string;
  canManage: boolean;
  analysisEnabled: boolean;
  analysisAvailable: boolean;
  analysisProvider: AiProvider | null;
  versions: ProjectVersionSummary[];
  lockState?: ProjectLockState | null;
}
