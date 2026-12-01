import { History } from "lucide-react";
import Link from "next/link";

export function ProjectVersionHistoryLink({
  projectId,
  workspace = "/projects",
  table = false,
}: {
  projectId: string;
  workspace?: "/projects" | "/admin/projects";
  table?: boolean;
}) {
  return (
    <Link
      className={table ? "icon-button" : "project-history-link"}
      href={`${workspace}/${encodeURIComponent(projectId)}/versions`}
      title="版本历史"
      aria-label="版本历史"
    >
      <History size={16} aria-hidden="true" />
      {table ? null : <span className="action-label">历史</span>}
    </Link>
  );
}
