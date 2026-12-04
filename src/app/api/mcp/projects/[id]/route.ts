import { z } from "zod";
import { getProjectById } from "@/lib/data";
import { query } from "@/lib/db";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpPublicationFailure, readMcpPublication } from "@/lib/mcp-project-api";
import { publicationResult } from "@/lib/mcp-publication";
import { mcpPage, mcpPageFields, mcpSearchParams } from "@/lib/mcp-query";
import { canManageProject, canViewProject } from "@/lib/project-permission";
import { updateProjectPublication } from "@/lib/project-publication";
import type { VersionAnalysisStatus } from "@/lib/version-history-types";
import { loadVersionHistory, parseVersion } from "@/lib/version-history";

export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };
const notFound = () => mcpJson({ message: "原型不存在或无权操作", code: "PROJECT_NOT_FOUND" }, 404);

async function authorize(request: Request, context: Context, manage: boolean) {
  const auth = await authenticateMcp(request);
  if (auth.response) return { response: auth.response };
  const { id } = await context.params;
  const project = z.uuid().safeParse(id).success ? await getProjectById(id) : null;
  if (!project) return { response: notFound() };
  const allowed = manage ? await canManageProject(auth.actor, project) : await canViewProject(auth.actor, project);
  if (!allowed) return { response: notFound() };
  return { actor: auth.actor, project };
}

export async function GET(request: Request, context: Context) {
  const access = await authorize(request, context, false);
  if (access.response) return access.response;
  const params = new URL(request.url).searchParams;
  const requestedVersion = params.get("version");
  if (requestedVersion !== null) {
    const version = parseVersion(requestedVersion);
    const history = version === null ? null : await loadVersionHistory(access.project, false, { version });
    const detail = history?.versions[0];
    if (!history || !detail) return mcpJson({ message: "原型版本不存在", code: "VERSION_NOT_FOUND" }, 404);
    return mcpJson({
      ...publicationResult(access.project.id, history.projectName, detail.version, detail.status),
      uploadedAt: detail.uploadedAt, uploadedBy: detail.uploadedBy, report: detail.report,
    });
  }
  if (params.get("history") === "true") {
    const page = z.object(mcpPageFields).safeParse(mcpSearchParams(request));
    if (!page.success) return mcpJson({ message: "请检查版本列表分页参数", code: "INVALID_FILTERS" }, 400);
    const { offset = 0, limit = 20 } = page.data;
    const history = await loadVersionHistory(access.project, false, { includeReport: false });
    if (!history) return notFound();
    const items = history.versions.slice(offset, offset + limit + 1).map(({ version, uploadedAt, uploadedBy, viewerUrl, status }) => ({
      version, uploadedAt, uploadedBy, previewUrl: viewerUrl, analysisStatus: status,
    }));
    return mcpJson({
      projectId: access.project.id, name: history.projectName, currentVersion: history.versions[0]?.version,
      ...mcpPage(items, offset, limit),
    });
  }
  const { rows: [current] } = await query<{ current_version: number; name: string; status: VersionAnalysisStatus }>(
    `select p.current_version, p.name, coalesce(a.status, 'initial') as status
       from projects p left join project_version_analyses a
         on a.project_id = p.id and a.version = p.current_version
      where p.id = $1 and p.department_id = $2 and p.owner_id = $3 and p.deleted_at is null`,
    [access.project.id, access.project.departmentId, access.project.ownerId],
  );
  if (!current) return notFound();
  return mcpJson(publicationResult(access.project.id, current.name, current.current_version, current.status));
}

export async function POST(request: Request, context: Context) {
  const access = await authorize(request, context, true);
  if (access.response) return access.response;
  try {
    const input = await readMcpPublication(request, access.project.id);
    const { published } = await updateProjectPublication(
      access.actor, access.project, input.form, input.upload, input.operation, input.expectedVersion,
    );
    return mcpJson(published);
  } catch (error) {
    return mcpPublicationFailure(error);
  }
}
