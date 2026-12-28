import { NextResponse } from "next/server";
import type { PoolClient } from "pg";
import { z } from "zod";
import { projectReviewPath, urlUnderBase, withBasePath } from "@/lib/app-path";
import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { query, withTransaction } from "@/lib/db";
import { getActiveAiAssistant } from "@/lib/ai-assistant-config";
import type { AiProvider } from "@/lib/ai-assistant-providers";
import { demoStore } from "@/lib/demo-store";
import { env, isDemoMode } from "@/lib/env";
import { canManageProject, canViewProject } from "@/lib/project-permission";
import { teamReviewEnabled } from "@/lib/project-review";
import { getProjectLockState } from "@/lib/project-locking";
import type { PrototypeProject } from "@/lib/types";
import type { ProjectVersionHistory, VersionAnalysisStatus, VersionReport } from "@/lib/version-history-types";

export function versionViewerPath(id: string, version: number) {
  return `/version-viewer/${encodeURIComponent(id)}/${version}/`;
}

export function parseVersion(value: string) {
  const version = Number(value);
  return /^[1-9]\d*$/.test(value) && version <= 2_147_483_647 ? version : null;
}

export async function authorizeVersionHistory(id: string, manage = false) {
  const actor = await getCurrentUser();
  if (!actor) return { response: errorResponse("请先登录", 401) };
  if (!isDemoMode && !z.uuid().safeParse(id).success) {
    return { response: errorResponse("原型不存在或无权查看", 404) };
  }
  const project = await getProjectById(id);
  if (!project || !(await canViewProject(actor, project))) {
    return { response: errorResponse("原型不存在或无权查看", 404) };
  }
  const canManage = await canManageProject(actor, project);
  if (manage && !canManage) return { response: errorResponse("无权管理此原型", 403) };
  return { project, canManage, actorId: actor.id, actorRole: actor.role };
}

export function errorResponse(message: string, status: number) {
  return NextResponse.json({ message }, { status, headers: { "cache-control": "private, no-store" } });
}

export function demoCurrentVersion(project: PrototypeProject) {
  return demoStore.currentVersions.get(project.id) ?? {
    version: 1, uploadedAt: project.createdAt, uploadedBy: project.ownerName,
  };
}

export async function loadVersionHistory(
  project: PrototypeProject, canManage: boolean, { version = null, includeReport = true }: {
    version?: number | null;
    includeReport?: boolean;
  } = {},
): Promise<ProjectVersionHistory | null> {
  const viewerUrl = (version: number) => urlUnderBase(env.demoUrl, versionViewerPath(project.id, version));
  const reviewUrl = (version: number) => teamReviewEnabled() ? withBasePath(projectReviewPath(project.id, version)) : undefined;
  if (isDemoMode) {
    const versions = [demoCurrentVersion(project), ...[...(demoStore.archivedVersions.get(project.id) ?? [])].reverse()];
    return {
      projectName: project.name, canManage, analysisEnabled: false, analysisAvailable: false, analysisProvider: null,
      versions: versions.filter((entry) => version === null || entry.version === version).map(({ version, uploadedAt, uploadedBy }) => ({
        version, uploadedAt, uploadedBy, viewerUrl: viewerUrl(version), reviewUrl: reviewUrl(version),
        status: version === 1 ? "initial" : "disabled", report: null, error: null,
      })),
    };
  }

  const result = await query<{
    version: number; uploaded_at: Date; uploaded_by: string; name: string; analysis_enabled: boolean;
    status: VersionAnalysisStatus; report: VersionReport | null; error: string | null;
  }>(
    `with versions as (
       select id as project_id, current_version as version,
              version_uploaded_at as uploaded_at, version_uploaded_by as uploaded_by
         from projects where id = $1
       union all
       select project_id, version, uploaded_at, uploaded_by
         from project_version_archives where project_id = $1
     )
     select v.version, v.uploaded_at, v.uploaded_by, p.name, p.analysis_enabled,
            coalesce(a.status, 'initial') as status,
            case when $4::boolean then a.report end as report,
            case when $4::boolean then a.error end as error
       from versions v join projects p on p.id = v.project_id
       left join project_version_analyses a on a.project_id = v.project_id and a.version = v.version
       where p.department_id = $2 and p.deleted_at is null and ($3::integer is null or v.version = $3)
      order by v.version desc`,
    [project.id, project.departmentId, version, includeReport],
  );
  const current = result.rows[0];
  if (!current) return null;
  const assistant = await getActiveAiAssistant();
  const analysisAvailable = Boolean(assistant.apiKey);
  return {
    projectName: current.name, canManage, analysisEnabled: current.analysis_enabled, analysisAvailable,
    analysisProvider: assistant.provider,
    versions: result.rows.map((row) => ({
      version: row.version,
      uploadedAt: row.uploaded_at.toISOString(),
      uploadedBy: row.uploaded_by,
      viewerUrl: viewerUrl(row.version),
      reviewUrl: reviewUrl(row.version),
      status: !analysisAvailable && (row.status === "queued" || row.status === "running") ? "unconfigured" : row.status,
      report: row.report,
      error: row.error,
    })),
  };
}

export async function versionHistoryResponse(project: PrototypeProject, canManage: boolean, actorId?: string) {
  const history = await loadVersionHistory(project, canManage);
  if (!history) return errorResponse("原型不存在或无权查看", 404);
  return NextResponse.json({
    ...history,
    lockState: actorId ? await getProjectLockState(project.id, actorId) : null,
  }, { headers: { "cache-control": "private, no-store" } });
}

export async function setVersionAnalysisEnabled(project: PrototypeProject, enabled: boolean, expectedProvider?: AiProvider) {
  return withTransaction(async (client) => {
    if (enabled) {
      const active = await getActiveAiAssistant(client, "share");
      if (expectedProvider && active.provider !== expectedProvider) return "configuration-changed";
    }
    const updated = await client.query(
      "update projects set analysis_enabled = $2 where id = $1 and department_id = $3 and deleted_at is null",
      [project.id, enabled, project.departmentId],
    );
    if (!updated.rowCount) return "not-found";
    if (!enabled) {
      await client.query(
        `update project_version_analyses set status = 'disabled', claim_token = null, lease_until = null, error = null
          where project_id = $1 and status in ('queued', 'running')`,
        [project.id],
      );
    }
    return "updated";
  });
}

export async function retryVersionAnalysis(project: PrototypeProject, version: number) {
  return withTransaction(async (client) => {
    const current = await client.query<{ analysis_enabled: boolean }>(
      "select analysis_enabled from projects where id = $1 and department_id = $2 and deleted_at is null for update",
      [project.id, project.departmentId],
    );
    if (!current.rows[0]?.analysis_enabled) return false;
    const updated = await client.query(
      `update project_version_analyses
          set status = 'queued', available_at = now(), attempts = 0,
              claim_token = null, lease_until = null, error = null, report = null
        where project_id = $1 and version = $2 and status in ('failed', 'unconfigured', 'completed')`,
      [project.id, version],
    );
    return Boolean(updated.rowCount);
  });
}

export async function getVersionProject(project: PrototypeProject, version: number, client?: PoolClient) {
  if (isDemoMode) {
    if (demoCurrentVersion(project).version === version) return project;
    return demoStore.archivedVersions.get(project.id)?.find((item) => item.version === version)?.project ?? null;
  }
  const statement = `select p.html_path from projects p
       where p.id = $1 and p.current_version = $2 and p.department_id = $3 and p.deleted_at is null
     union all
     select a.html_path from project_version_archives a join projects p on p.id = a.project_id
       where p.id = $1 and a.version = $2 and p.department_id = $3 and p.deleted_at is null`;
  const parameters = [project.id, version, project.departmentId];
  const result = await (client ? client.query<{ html_path: string }>(statement, parameters) : query<{ html_path: string }>(statement, parameters));
  return result.rows[0] ? { ...project, htmlPath: result.rows[0].html_path } : null;
}
