"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/app-path";
import type { TrashedProject } from "@/lib/types";

const dateTime = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai",
});

export function ProjectTrash({ projects }: { projects: TrashedProject[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [restored, setRestored] = useState<Set<string>>(() => new Set());
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const visible = projects.filter(({ id, deletedAt }) => !restored.has(`${id}:${deletedAt}`));

  async function restore(project: TrashedProject) {
    setPending(project.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(withBasePath(`/api/projects/${encodeURIComponent(project.id)}/restore`), { method: "POST" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message ?? "恢复失败，请重试。");
      }
      setRestored((ids) => new Set(ids).add(`${project.id}:${project.deletedAt}`));
      setMessage(`已恢复「${project.name}」。`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "恢复失败，请重试。");
    } finally {
      setPending(null);
    }
  }

  return <>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {visible.length ? (
      <div className="data-table-wrap">
        <table className="data-table" aria-label="回收站原型">
          <thead><tr>
            <th scope="col">原型名称</th><th scope="col">负责人</th><th scope="col">所属部门</th>
            <th scope="col">删除时间</th><th scope="col">删除人</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>{visible.map((project) => (
            <tr key={project.id}>
              <th scope="row">{project.name}</th>
              <td>{project.ownerName}</td><td>{project.departmentName}</td>
              <td><time dateTime={project.deletedAt}>{dateTime.format(new Date(project.deletedAt))}</time></td>
              <td>{project.deletedByName ?? "未知"}</td>
              <td><button className="ui-button ui-button-sm" type="button" disabled={pending !== null}
                aria-label={`恢复原型 ${project.name}`} onClick={() => void restore(project)}>
                <RotateCcw size={15} aria-hidden="true" />{pending === project.id ? "恢复中…" : "恢复"}
              </button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    ) : <div className="empty-state"><b>回收站为空</b></div>}
  </>;
}
