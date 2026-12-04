import { z } from "zod";
import { getProjectById } from "@/lib/data";
import { query } from "@/lib/db";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpPublicationFailure, readMcpPublication } from "@/lib/mcp-project-api";
import { publicationResult } from "@/lib/mcp-publication";
import { canManageProject, canViewProject } from "@/lib/project-permission";
import { updateProjectPublication } from "@/lib/project-publication";
import type { VersionAnalysisStatus } from "@/lib/version-history-types";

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
