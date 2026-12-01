import "server-only";

import { randomUUID } from "node:crypto";
import { demoStore } from "@/lib/demo-store";
import { attachDemoDocumentImages, referencedDocumentImages, releaseDemoDocumentImages } from "@/lib/project-document-images";
import {
  applyDocumentFields, DocumentError, documentUnavailable, documentVersionUnavailable, nextDocumentVersion,
  projectUnavailable, requireDocumentDeletionPermission, requireExpectedDocumentVersion,
  requireMultipleDocumentVersions, sameDocumentContent, type DocumentSaveInput, type parseDocumentSave,
} from "@/lib/project-document-input";
import {
  documentNameKey, type DocumentDetail, type DocumentFormat, type DocumentKind, type DocumentSummary, type DocumentVersion,
} from "@/lib/project-document-types";
import { canManageProject, canViewProject } from "@/lib/project-permission";
import type { UserProfile } from "@/lib/types";

interface DemoDocumentVersion extends DocumentVersion {
  name: string;
  kind: DocumentKind;
  tags: string[];
  markdown: string;
  format: DocumentFormat;
  externalUrl: string | null;
}

interface DemoDocument {
  id: string;
  projectId: string;
  createdBy: string;
  versions: Map<number, DemoDocumentVersion>;
  lastVersion: number;
  currentVersion: number;
  followers: Set<string>;
  deletions: { version: number; deletedBy: string; deletedAt: string }[];
}

declare global {
  var __prototypeDemoDocuments: WeakMap<object, Map<string, DemoDocument>> | undefined;
}

function demoDocuments() {
  globalThis.__prototypeDemoDocuments ??= new WeakMap();
  let store = globalThis.__prototypeDemoDocuments.get(demoStore.htmlFiles);
  if (!store) {
    store = new Map();
    globalThis.__prototypeDemoDocuments.set(demoStore.htmlFiles, store);
  }
  return store;
}

export async function demoProjectContext(actor: UserProfile, projectId?: string, documentId?: string) {
  const user = demoStore.users.find((entry) => entry.id === actor.id && entry.status === "active" && !entry.mustChangePassword);
  if (!user) throw new DocumentError("请先登录", 401, "UNAUTHORIZED");
  const documents = demoDocuments();
  const project = demoStore.projects.find((entry) => entry.id === (projectId ?? documents.get(documentId ?? "")?.projectId));
  if (!project || !(await canViewProject(user, project))) throw projectId ? projectUnavailable() : documentUnavailable();
  const canManage = await canManageProject(user, project);
  return { project, documents, user, canManage };
}

function requireDemoDocument(documents: Map<string, DemoDocument>, projectId: string, documentId: string) {
  const doc = documents.get(documentId);
  if (!doc || doc.projectId !== projectId || !doc.currentVersion) throw documentUnavailable();
  return doc;
}

function summary(doc: DemoDocument, row: DemoDocumentVersion, user: UserProfile, canManage: boolean): DocumentSummary {
  const { version, name, kind, tags, editedBy, editedAt } = row;
  return {
    id: doc.id, version, name, kind, tags, editedBy, editedAt, format: row.format ?? "markdown",
    canDelete: canManage || doc.createdBy === user.id,
    following: doc.followers.has(user.id),
  };
}

function detail(doc: DemoDocument, row: DemoDocumentVersion, user: UserProfile, canManage: boolean): DocumentDetail {
  return {
    ...summary(doc, row, user, canManage),
    projectId: doc.projectId,
    currentVersion: doc.currentVersion,
    markdown: row.markdown,
    externalUrl: row.externalUrl ?? null,
    versions: [...doc.versions.values()].reverse().map(({ version, editedBy, editedAt }) => ({ version, editedBy, editedAt })),
  };
}

export async function listDemoDocuments(actor: UserProfile, projectId: string) {
  const { project, documents, user, canManage } = await demoProjectContext(actor, projectId);
  const summaries = [...documents.values()]
    .filter((doc) => doc.projectId === projectId && doc.currentVersion)
    .map((doc) => summary(doc, doc.versions.get(doc.currentVersion)!, user, canManage))
    .sort((a, b) => b.editedAt.localeCompare(a.editedAt) || a.name.localeCompare(b.name));
  return {
    documents: summaries, projectName: project.name, canEdit: true,
    tags: Array.from(new Set(summaries.flatMap((doc) => doc.tags))).sort(),
  };
}

export async function getDemoDocument(actor: UserProfile, documentId: string, projectId?: string, version?: number) {
  const { project, documents, user, canManage } = await demoProjectContext(actor, projectId, documentId);
  const doc = requireDemoDocument(documents, project.id, documentId);
  const row = doc.versions.get(version ?? doc.currentVersion);
  if (!row) throw documentVersionUnavailable();
  return detail(doc, row, user, canManage);
}

export async function saveDemoDocument(
  actor: UserProfile, input: DocumentSaveInput, data: ReturnType<typeof parseDocumentSave>,
) {
  const { project, documents, user, canManage } = await demoProjectContext(actor, input.projectId, input.documentId);
  let doc = input.documentId
    ? requireDemoDocument(documents, project.id, input.documentId)
    : data.format === "markdown" ? [...documents.values()].find((entry) => {
      const version = entry.versions.get(entry.currentVersion);
      return entry.projectId === project.id && version && version.format !== "link"
        && documentNameKey(version.name) === documentNameKey(data.name!);
    }) : undefined;
  if (!doc && data.expectedVersion !== undefined) throw documentUnavailable();
  if (doc) requireExpectedDocumentVersion(data.expectedVersion, doc.currentVersion, doc.id, !input.documentId);
  const previous = doc?.versions.get(doc.currentVersion);
  const content = applyDocumentFields(data, previous);
  if (doc && previous && sameDocumentContent(previous, content)) return detail(doc, previous, user, canManage);
  const version = nextDocumentVersion(doc?.lastVersion ?? 0);
  attachDemoDocumentImages(project.id, referencedDocumentImages(content.markdown, project.id));
  if (!doc) {
    doc = {
      id: randomUUID(), projectId: project.id, createdBy: user.id, versions: new Map(),
      lastVersion: 0, currentVersion: 0, followers: new Set(), deletions: [],
    };
    documents.set(doc.id, doc);
  }
  const saved = { ...content, version, editedBy: user.name, editedAt: new Date().toISOString() };
  doc.currentVersion = version;
  doc.lastVersion = version;
  doc.versions.set(version, saved);
  return detail(doc, saved, user, canManage);
}

export async function deleteDemoDocument(actor: UserProfile, projectId: string, documentId: string, version?: number) {
  const { project, documents, user, canManage } = await demoProjectContext(actor, projectId);
  const doc = requireDemoDocument(documents, project.id, documentId);
  requireDocumentDeletionPermission(canManage || doc.createdBy === user.id);
  const deletedAt = new Date().toISOString();
  if (version === undefined) {
    for (const [deletedVersion, entry] of doc.versions) {
      releaseDemoDocumentImages(project.id, referencedDocumentImages(entry.markdown, project.id));
      doc.deletions.push({ version: deletedVersion, deletedBy: user.name, deletedAt });
    }
    doc.versions.clear();
    doc.followers.clear();
    doc.currentVersion = 0;
    return { deleted: true as const };
  }
  const entry = doc.versions.get(version);
  if (!entry) throw documentVersionUnavailable();
  requireMultipleDocumentVersions(doc.versions.size);
  doc.deletions.push({ version, deletedBy: user.name, deletedAt });
  releaseDemoDocumentImages(project.id, referencedDocumentImages(entry.markdown, project.id));
  doc.versions.delete(version);
  if (doc.currentVersion === version) doc.currentVersion = [...doc.versions.keys()].at(-1)!;
  return { currentVersion: doc.currentVersion };
}

export async function followDemoDocument(actor: UserProfile, projectId: string, documentId: string, following: boolean) {
  const { project, documents, user } = await demoProjectContext(actor, projectId);
  const doc = requireDemoDocument(documents, project.id, documentId);
  if (following) doc.followers.add(user.id);
  else doc.followers.delete(user.id);
  return { following };
}
