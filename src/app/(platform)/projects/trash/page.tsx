import { PagePanel } from "@/components/page-panel";
import { ProjectTrash } from "@/components/project-trash";
import { requireUser } from "@/lib/auth";
import { listTrashedProjects } from "@/lib/project-trash";

export default async function ProjectTrashPage() {
  const actor = await requireUser();
  return <PagePanel title="回收站"><ProjectTrash projects={await listTrashedProjects(actor)} /></PagePanel>;
}
