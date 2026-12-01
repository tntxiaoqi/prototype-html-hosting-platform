export const documentKinds = ["product", "technical", "interaction", "test", "other"] as const;
export type DocumentKind = (typeof documentKinds)[number];
export type DocumentFormat = "markdown" | "link";

export const documentKindLabels: Record<DocumentKind, string> = {
  product: "产品文档",
  technical: "技术文档",
  interaction: "交互文档",
  test: "测试文档",
  other: "其他",
};

export const maxDocumentBytes = 1024 * 1024;
export const maxDocumentImageBytes = 5 * 1024 * 1024;

export function documentNameKey(name: string) {
  return name.normalize("NFC").trim().replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export interface DocumentVersion {
  version: number;
  editedBy: string;
  editedAt: string;
}

export interface DocumentSummary extends DocumentVersion {
  id: string;
  name: string;
  kind: DocumentKind;
  format: DocumentFormat;
  tags: string[];
  canDelete: boolean;
  following: boolean;
}

export interface DocumentDetail extends DocumentSummary {
  projectId: string;
  currentVersion: number;
  markdown: string;
  externalUrl: string | null;
  versions: DocumentVersion[];
}

export interface DocumentList {
  documents: DocumentSummary[];
  projectName: string;
  canEdit: boolean;
  tags: string[];
}
