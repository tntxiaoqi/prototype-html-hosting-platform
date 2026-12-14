import { z } from "zod";
import { query } from "@/lib/db";
import { getProjectAccessDepartmentIds } from "@/lib/department-scope";
import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpPublicationFailure, readMcpPublication } from "@/lib/mcp-project-api";
import { mcpPage, mcpPrototypeFilters, mcpSearchParams } from "@/lib/mcp-query";
import { createProjectPublication } from "@/lib/project-publication";
import { projectTagKey } from "@/lib/project-tags";

export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await authenticateMcp(request);
  if (auth.response) return auth.response;
  const filters = z.object(mcpPrototypeFilters).safeParse(mcpSearchParams(request));
  if (!filters.success) return mcpJson({ message: "请检查原型查询条件和分页参数", code: "INVALID_FILTERS" }, 400);
  const { query: name, department, tag, offset = 0, limit = 20 } = filters.data;
  const allowed = await getProjectAccessDepartmentIds(auth.actor);
  const { rows } = await query(
    `select p.id as "projectId", p.name, p.current_version as version, p.tags,
            d.id as "departmentId", d.name as "departmentName", u.name as "ownerName"
       from projects p join departments d on d.id = p.department_id join users u on u.id = p.owner_id
      where p.deleted_at is null
        and (p.owner_id = $1 or p.department_id = any($2::uuid[]) or exists (
          select 1 from project_collaboration_departments cd
           where cd.project_id = p.id and cd.department_id = any($2::uuid[])
        ) or exists (
          select 1 from project_access_requests r where r.project_id = p.id and r.requester_id = $1 and r.status = 'approved'
        ))
        and ($3::text is null or strpos(lower(p.name), lower($3)) > 0)
        and ($4::text is null or lower(d.name) = lower($4) or d.id::text = lower($4))
        and ($5::text is null or $5 = any(p.tags))
      order by p.updated_at desc, p.id limit $6 offset $7`,
    [auth.actor.id, [...allowed], name ?? null, department ?? null, tag ? projectTagKey(tag) : null, limit + 1, offset],
  );
  return mcpJson(mcpPage(rows, offset, limit));
}

export async function POST(request: Request) {
  const auth = await authenticateMcp(request);
  if (auth.response) return auth.response;
  try {
    const { form, upload, operation } = await readMcpPublication(request);
    const { published } = await createProjectPublication(auth.actor, form, upload, operation);
    return mcpJson(published, 201);
  } catch (error) {
    return mcpPublicationFailure(error);
  }
}
