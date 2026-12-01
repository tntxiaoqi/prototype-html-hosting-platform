import { ProjectVersionHistoryPage } from "@/components/project-version-history";

export default async function DepartmentVersionsPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const [{ id }, { version }] = await Promise.all([params, searchParams]);
  const initialVersion = typeof version === "string" ? version : undefined;
  return <ProjectVersionHistoryPage key={`${id}:${initialVersion ?? ""}`} projectId={id} workspace="/admin/projects" initialVersion={initialVersion} />;
}
