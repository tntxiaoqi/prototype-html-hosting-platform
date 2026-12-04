import "server-only";

import { compare, hash, truncates } from "bcryptjs";
import { cookies } from "next/headers";
import { nanoid } from "nanoid";
import { z } from "zod";
import { withBasePath } from "@/lib/app-path";
import { query } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { env, isDemoMode } from "@/lib/env";
import { documentContentImageIds, loadDocumentImage } from "@/lib/project-document-images";
import { DocumentError, documentUnavailable } from "@/lib/project-document-input";
import { demoProjectContext, getDemoDocumentByShareCode, requireDemoDocument } from "@/lib/project-documents-demo";
import { withDocumentProject } from "@/lib/project-documents";
import { documentSharePath, type DocumentShareSettings } from "@/lib/project-document-share-types";
import { readRequestJson } from "@/lib/request-json";
import { decryptSharePassword, encryptSharePassword } from "@/lib/share-password-crypto";
import { verifyShareGrant } from "@/lib/share-session";
import type { DocumentContent } from "@/lib/project-document-types";
import type { UserProfile } from "@/lib/types";
import { resolveVisitorId, VISITOR_COOKIE } from "@/lib/visitor-session";

export interface StoredDocumentShare {
  code: string | null;
  enabled: boolean;
  expiresAt: string | null;
  passwordHash: string | null;
  passwordEncrypted: string | null;
  shareVersion: number;
}

interface SharedDocument extends StoredDocumentShare {
  id: string;
  projectId: string;
  version: number;
  content: DocumentContent;
}

const shareColumns = `d.share_code as code, d.share_enabled as enabled, d.share_expires_at as "expiresAt",
  d.share_password_hash as "passwordHash", d.share_password_encrypted as "passwordEncrypted", d.share_version as "shareVersion"`;
type ShareRow = Omit<StoredDocumentShare, "expiresAt"> & { expiresAt: Date | null };

const inputSchema = z.object({
  enabled: z.boolean(),
  expiresAt: z.iso.datetime().nullable().optional(),
  password: z.string().max(64).refine((value) => !truncates(value), "密码最多为 72 字节").optional(),
});
type ShareInput = z.infer<typeof inputSchema>;

export async function readDocumentShareInput(request: Request) {
  const parsed = inputSchema.safeParse(await readRequestJson(request));
  if (!parsed.success) throw new DocumentError("请检查分享开关、截止时间和访问密码", 400, "INVALID_DOCUMENT_SHARE");
  if (parsed.data.expiresAt && Date.parse(parsed.data.expiresAt) <= Date.now()) {
    throw new DocumentError("分享截止时间必须晚于当前时间", 400, "INVALID_DOCUMENT_SHARE");
  }
  return parsed.data;
}

function shareSettings(share?: StoredDocumentShare, demoPassword?: string): DocumentShareSettings {
  return {
    enabled: share?.enabled ?? false,
    expiresAt: share?.expiresAt ?? null,
    password: demoPassword ?? decryptSharePassword(share?.passwordEncrypted) ?? "",
    url: share?.code ? new URL(withBasePath(documentSharePath(share.code)), env.demoUrl).href : null,
  };
}

function requireShareManager(canManage: boolean) {
  if (!canManage) throw new DocumentError("无权管理此文档的分享", 403, "DOCUMENT_SHARE_FORBIDDEN");
}

export async function manageDocumentShare(
  actor: UserProfile, projectId: string, documentId: string, input?: ShareInput,
) {
  const password = input?.enabled ? input.password ?? "" : "";
  const passwordHash = password ? await hash(password, 10) : null;
  const passwordEncrypted = password && !isDemoMode ? encryptSharePassword(password) : null;

  if (isDemoMode) {
    const { documents, canManage } = await demoProjectContext(actor, projectId);
    requireShareManager(canManage);
    const doc = requireDemoDocument(documents, projectId, documentId);
    if (input) {
      doc.sharePassword = password;
      doc.share = {
        code: doc.share?.code ?? (input.enabled ? nanoid(24) : null),
        enabled: input.enabled,
        expiresAt: input.enabled ? input.expiresAt ?? null : null,
        passwordHash,
        passwordEncrypted,
        shareVersion: (doc.share?.shareVersion ?? 1) + 1,
      };
    }
    return shareSettings(doc.share, doc.sharePassword);
  }

  return withDocumentProject(actor, { projectId, documentId }, Boolean(input), async (client, _user, project, canManage) => {
    requireShareManager(canManage);
    const result = input
      ? await client.query<ShareRow>(
        `update project_documents d set share_code = coalesce(d.share_code, $3), share_enabled = $4,
           share_expires_at = $5, share_password_hash = $6, share_password_encrypted = $7, share_version = d.share_version + 1
         where d.project_id = $1 and d.id = $2 and d.deleted_at is null returning ${shareColumns}`,
        [project.id, documentId, input.enabled ? nanoid(24) : null, input.enabled,
          input.enabled ? input.expiresAt ?? null : null, passwordHash, passwordEncrypted],
      )
      : await client.query<ShareRow>(
        `select ${shareColumns} from project_documents d where d.project_id = $1 and d.id = $2 and d.deleted_at is null`,
        [project.id, documentId],
      );
    const row = result.rows[0];
    if (!row) throw documentUnavailable();
    return shareSettings({ ...row, expiresAt: row.expiresAt?.toISOString() ?? null });
  });
}

export async function getSharedDocument(code: string): Promise<SharedDocument | null> {
  if (!/^[\w-]{24}$/.test(code)) return null;
  if (isDemoMode) return getDemoDocumentByShareCode(code);
  const { rows: [row] } = await query<ShareRow & DocumentContent & { id: string; projectId: string; version: number }>(
    `select ${shareColumns}, d.id, d.project_id as "projectId", v.version,
       v.name, v.format, v.markdown, v.description, v.external_url as "externalUrl", v.html, v.image_id as "imageId", v.image_ids as "imageIds"
       from project_documents d join projects p on p.id = d.project_id
       join project_document_versions v on v.document_id = d.id and v.version = d.current_version
      where d.share_code = $1 and d.deleted_at is null and p.deleted_at is null`,
    [code],
  );
  if (!row) return null;
  const { name, format, markdown, description, externalUrl, html, imageId, imageIds, ...share } = row;
  return { ...share, expiresAt: share.expiresAt?.toISOString() ?? null, content: { name, format, markdown, description, externalUrl, html, imageId, imageIds } };
}

export function documentShareStatus(share: StoredDocumentShare) {
  if (!share.enabled) return "disabled";
  if (share.expiresAt && Date.parse(share.expiresAt) <= Date.now()) return "expired";
  return "enabled";
}

export function documentShareCookie(code: string) {
  return "document_share_" + code;
}

export function documentShareGrantScope(documentId: string) {
  return "document:" + documentId;
}

export async function canReadSharedDocument(code: string, document: SharedDocument) {
  if (documentShareStatus(document) !== "enabled") return false;
  if (!document.passwordHash) return true;
  const cookieStore = await cookies();
  return verifyShareGrant(
    cookieStore.get(documentShareCookie(code))?.value, documentShareGrantScope(document.id),
    resolveVisitorId(cookieStore.get(VISITOR_COOKIE)?.value), document.shareVersion,
  );
}

export async function getSharedDocumentImage(code: string, imageId: string) {
  if (!z.uuid().safeParse(imageId).success) return null;
  const document = await getSharedDocument(code);
  if (!document || !(await canReadSharedDocument(code, document))) return null;
  if (isDemoMode) {
    if (!documentContentImageIds(document.content, document.projectId).includes(imageId)) return null;
    return loadDocumentImage(document.projectId, imageId);
  }
  const { rows: [image] } = await query<{ bytes: Buffer; mimeType: string }>(
    `select i.bytes, i.mime_type as "mimeType"
       from project_document_version_images a join project_document_images i on i.id = a.image_id
       join project_documents d on d.id = a.document_id and d.current_version = a.version
       join projects p on p.id = d.project_id and p.id = i.project_id
      where a.document_id = $1 and a.version = $2 and a.image_id = $3 and d.share_version = $4
        and d.deleted_at is null and p.deleted_at is null and d.share_enabled
        and (d.share_expires_at is null or d.share_expires_at > now())`,
    [document.id, document.version, imageId, document.shareVersion],
  );
  return image ?? null;
}

const attemptWindow = 15 * 60_000;
const demoAttempts = new WeakMap<object, Map<string, { start: number; count: number }>>();

async function reservePasswordAttempt(id: string, ipAddress: string) {
  if (isDemoMode) {
    let attempts = demoAttempts.get(demoStore.htmlFiles);
    if (!attempts) {
      attempts = new Map();
      demoAttempts.set(demoStore.htmlFiles, attempts);
    }
    const key = id + ":" + ipAddress;
    const now = Date.now();
    const current = attempts.get(key);
    const count = current && current.start + attemptWindow > now ? current.count + 1 : 1;
    if (count > 10) return false;
    attempts.set(key, { start: count === 1 ? now : current!.start, count });
    return true;
  }
  const result = await query(
    `insert into project_document_share_attempts as a (document_id, ip_address, failed_count)
      values ($1, $2, 1) on conflict (document_id, ip_address) do update
      set failed_count = case when a.window_started_at <= now() - interval '15 minutes' then 1 else a.failed_count + 1 end,
          window_started_at = case when a.window_started_at <= now() - interval '15 minutes' then now() else a.window_started_at end
      where a.failed_count < 10 or a.window_started_at <= now() - interval '15 minutes' returning failed_count`,
    [id, ipAddress],
  );
  return Boolean(result.rowCount);
}

async function releasePasswordAttempt(id: string, ipAddress: string) {
  if (isDemoMode) {
    const attempt = demoAttempts.get(demoStore.htmlFiles)?.get(id + ":" + ipAddress);
    if (attempt && attempt.count > 0) attempt.count--;
  } else {
    await query(
      "update project_document_share_attempts set failed_count = greatest(0, failed_count - 1) where document_id = $1 and ip_address = $2",
      [id, ipAddress],
    );
  }
}

export async function verifyDocumentSharePassword(document: SharedDocument, password: string, ip: string | null) {
  if (!document.passwordHash) return "invalid";
  const ipAddress = ip ?? "0.0.0.0";
  if (!(await reservePasswordAttempt(document.id, ipAddress))) return "limited";
  if (!password || truncates(password) || !(await compare(password, document.passwordHash))) return "invalid";
  await releasePasswordAttempt(document.id, ipAddress);
  return "verified";
}
