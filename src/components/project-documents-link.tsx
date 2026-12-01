import { FileText } from "lucide-react";
import { withBasePath } from "@/lib/app-path";

export function ProjectDocumentsLink({ projectId, table = false, fromDepartment = false }: {
  projectId: string;
  table?: boolean;
  fromDepartment?: boolean;
}) {
  const url = withBasePath(`/projects/${encodeURIComponent(projectId)}/documents${fromDepartment ? "?from=department" : ""}`);
  return (
    <a
      className={table ? "icon-button" : "project-history-link"}
      href={url}
      title="文档"
      aria-label="文档"
    >
      <FileText size={16} aria-hidden="true" />
      {table ? null : <span className="action-label">文档</span>}
    </a>
  );
}
