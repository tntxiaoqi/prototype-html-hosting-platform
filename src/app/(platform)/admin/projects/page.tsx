import { AdminProjectsWorkspace } from "@/components/admin-projects-workspace";
import { requireUser } from "@/lib/auth";
import { listCategories, listDepartments, listProjectsForDepartments } from "@/lib/data";
import { getAllowedDepartmentIds, getProjectAccessDepartmentIds } from "@/lib/department-scope";
import { env } from "@/lib/env";
import { teamReviewEnabled } from "@/lib/project-review";

export default async function AdminProjectsPage() {
  const actor = await requireUser();
  const canManage = actor.role !== "user";
  const [allDepartments, managed, categories] = await Promise.all([listDepartments(), getAllowedDepartmentIds(actor), listCategories()]);
  const allowed = await getProjectAccessDepartmentIds(actor, undefined, managed);
  const departments = allDepartments.filter((item) => allowed.has(item.id));
  const projects = await listProjectsForDepartments(allowed, {
    managedDepartmentIds: canManage ? managed : undefined,
    includeCollaboration: true,
    ownerId: actor.id,
  });
  return (
    <AdminProjectsWorkspace
      initialProjects={projects}
      departments={departments}
      managedDepartmentIds={canManage ? [...managed] : []}
      collaborationDepartments={allDepartments}
      actorId={actor.id}
      canManageAllDepartments={actor.role === "super_admin"}
      categories={categories}
      demoUrl={env.demoUrl}
      teamReview={teamReviewEnabled()}
      canManage={canManage}
    />
  );
}
