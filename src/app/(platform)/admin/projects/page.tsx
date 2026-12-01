import { AdminProjectsWorkspace } from "@/components/admin-projects-workspace";
import { requireUser } from "@/lib/auth";
import { listCategories, listDepartments, listProjectsForDepartments } from "@/lib/data";
import { getAllowedDepartmentIds } from "@/lib/department-scope";
import { env } from "@/lib/env";

export default async function AdminProjectsPage() {
  const actor = await requireUser();
  const canManage = actor.role !== "user";
  const [allDepartments, allowed, categories] = await Promise.all([listDepartments(), getAllowedDepartmentIds(actor), listCategories()]);
  const departments = allDepartments.filter((item) => allowed.has(item.id));
  const projects = await listProjectsForDepartments(allowed, {
    includeShareDetails: canManage,
    includeCollaboration: true,
    ownerId: actor.id,
  });
  return (
    <AdminProjectsWorkspace
      initialProjects={projects}
      departments={departments}
      collaborationDepartments={allDepartments}
      actorId={actor.id}
      canManageAllDepartments={actor.role === "super_admin"}
      categories={categories}
      demoUrl={env.demoUrl}
      canManage={canManage}
    />
  );
}
