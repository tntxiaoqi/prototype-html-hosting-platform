export const documentKinds = ["product", "technical", "interaction", "test", "other"] as const;
export type DocumentKind = (typeof documentKinds)[number];
export const documentFormats = ["markdown", "html", "image", "link"] as const;
export type DocumentFormat = (typeof documentFormats)[number];

export const documentKindLabels: Record<DocumentKind, string> = {
  product: "产品文档",
  technical: "技术文档",
  interaction: "交互文档",
  test: "测试文档",
  other: "其他",
};

export const maxDocumentBytes = 1024 * 1024;
export const maxDocumentImageBytes = 5 * 1024 * 1024;
export const maxDocumentDescriptionLength = 500;
export const maxMcpDocumentImageBytes = 50 * 1024 * 1024;
export const maxMcpDocumentImages = 20;

const imageExtensions: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
};

export const documentFileAccept = [".md", ".html", ".htm", ...Object.keys(imageExtensions)].join(",");

export function documentImageMimeType(name: string) {
  return imageExtensions[documentNameKey(name).match(/\.[^.]+$/)?.[0] ?? ""];
}

export function documentFileFormat(name: string): Exclude<DocumentFormat, "link"> | undefined {
  if (documentImageMimeType(name)) return "image";
  if (/\.md$/i.test(name.trim())) return "markdown";
  if (/\.html?$/i.test(name.trim())) return "html";
}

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
  canShare: boolean;
  following: boolean;
}

export interface DocumentContent {
  name: string;
  format: DocumentFormat;
  markdown: string;
  externalUrl: string | null;
  description: string;
  html: string | null;
  imageId: string | null;
  imageIds: string[];
}

export function orderedDocumentImages(content: Pick<DocumentContent, "imageId"> & { imageIds?: string[] }) {
  return content.imageIds ?? (content.imageId ? [content.imageId] : []);
}

export interface DocumentDetail extends DocumentSummary, DocumentContent {
  projectId: string;
  currentVersion: number;
  versions: DocumentVersion[];
}

export interface DocumentList {
  documents: DocumentSummary[];
  projectName: string;
  canEdit: boolean;
  tags: string[];
}
