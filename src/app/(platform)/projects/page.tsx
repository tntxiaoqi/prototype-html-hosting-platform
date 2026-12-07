import { ProjectsWorkspace } from "@/components/projects-workspace";
import { requireUser } from "@/lib/auth";
import { listCategories, listDepartments, listGroups, listProjectsForOwner } from "@/lib/data";
import { env } from "@/lib/env";
import { teamReviewEnabled } from "@/lib/project-review";
import { getStorageUsageBytes } from "@/lib/storage-budget";

export default async function ProjectsPage() {
  const user = await requireUser();
  const [projects, groups, categories, storageBytes, departments] = await Promise.all([
    listProjectsForOwner(user.id),
    listGroups(user.id),
    listCategories(),
    getStorageUsageBytes(user.id),
    listDepartments(),
  ]);
  return (
    <ProjectsWorkspace
      initialProjects={projects}
      initialGroups={groups}
      categories={categories}
      departments={departments}
      ownerDepartmentId={user.departmentId}
      demoUrl={env.demoUrl}
      teamReview={teamReviewEnabled()}
      storageBytes={storageBytes}
      storageLimitBytes={user.storageQuotaBytes}
    />
  );
}
