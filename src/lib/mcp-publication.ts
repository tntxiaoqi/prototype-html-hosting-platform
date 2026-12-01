import "server-only";

import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { urlUnderBase } from "@/lib/app-path";
import { env } from "@/lib/env";
import type { VersionAnalysisStatus } from "@/lib/version-history-types";

export interface PublicationResult {
  projectId: string;
  name: string;
  version: number;
  previewUrl: string;
  analysisStatus: VersionAnalysisStatus;
}

export interface PublicationOperation {
  id: string;
  fingerprint: string;
}

export class PublicationError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly currentVersion?: number) {
    super(message);
  }
}

export function publicationResult(
  projectId: string, name: string, version: number, analysisStatus: VersionAnalysisStatus,
): PublicationResult {
  return { projectId, name, version, analysisStatus, previewUrl: urlUnderBase(env.demoUrl, `/version-viewer/${projectId}/${version}/`) };
}

export async function publicationOperation(id: string, file: File, fields: unknown[]): Promise<PublicationOperation> {
  const hash = createHash("sha256").update(JSON.stringify([...fields, file.name, file.size]));
  hash.update(Buffer.from(await file.arrayBuffer()));
  return { id, fingerprint: hash.digest("hex") };
}

export async function getRecordedPublication<Result = PublicationResult>(client: PoolClient, actorId: string, operation: PublicationOperation) {
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`mcp:${actorId}:${operation.id}`]);
  const { rows: [entry] } = await client.query<{ fingerprint: string; result: Result }>(
    "select fingerprint, result from mcp_publications where user_id = $1 and operation_id = $2",
    [actorId, operation.id],
  );
  if (entry && entry.fingerprint !== operation.fingerprint) {
    throw new PublicationError("此发布请求 ID 已用于其他内容", 409, "OPERATION_CONFLICT");
  }
  return entry?.result ?? null;
}

export async function recordPublication(
  client: PoolClient, actorId: string, operation: PublicationOperation, result: object,
) {
  await client.query(
    "insert into mcp_publications (user_id, operation_id, fingerprint, result) values ($1, $2, $3, $4)",
    [actorId, operation.id, operation.fingerprint, result],
  );
}
