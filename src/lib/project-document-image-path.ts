export const documentImageAccept = "image/png,image/jpeg,image/webp,image/gif";

const assetPathPattern = /^\/api\/projects\/([a-z0-9-]+)\/documents\/images\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/;

export function documentImagePath(projectId: string, imageId: string) {
  return `/api/projects/${projectId}/documents/images/${imageId}`;
}

export function documentImageReference(url: string) {
  const match = assetPathPattern.exec(url);
  return match ? { projectId: match[1], imageId: match[2] } : null;
}
