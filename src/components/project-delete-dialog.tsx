"use client";

import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { withBasePath } from "@/lib/app-path";
import type { PrototypeProject } from "@/lib/types";

export function ProjectDeleteDialog({ project, onClose, onUpdate, onDeleted }: {
  project: PrototypeProject;
  onClose: () => void;
  onUpdate: () => void;
  onDeleted: () => void;
}) {
  const [phase, setPhase] = useState<"checking" | "confirm" | "deleting" | "blocked">("checking");
  const [error, setError] = useState("");
  const path = withBasePath(`/api/projects/${project.id}`);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      try {
        const response = await fetch(`${path}/delete-check`, { cache: "no-store", signal });
        const result = await response.json();
        if (signal.aborted) return;
        if (!response.ok || typeof result.canDelete !== "boolean") {
          setError(result.message || "无法检查关联文档，请稍后重试。");
          return;
        }
        setPhase(result.canDelete ? "confirm" : "blocked");
      } catch {
        if (!signal.aborted) setError("无法检查关联文档，请稍后重试。");
      }
    }
    void check();
    return () => controller.abort();
  }, [path]);

  async function remove() {
    if (phase !== "confirm") return;
    setPhase("deleting");
    try {
      const response = await fetch(path, { method: "DELETE" });
      if (response.ok) return onDeleted();
      const result = await response.json();
      if (response.status === 409 && result.code === "PROJECT_HAS_COLLABORATOR_DOCUMENTS") {
        setPhase("blocked");
        return;
      }
      setError(result.message || "删除失败，请稍后重试。");
    } catch {
      setError("无法确认删除结果，请刷新页面后重试。");
    }
  }

  if (error || phase === "checking") {
    return <ConfirmDialog open notice title={error ? "暂时无法删除原型" : "正在检查关联文档…"}
      description={error || project.name} confirmLabel={null} onCancel={onClose} onConfirm={onClose} />;
  }
  if (phase === "blocked") {
    return <ConfirmDialog open notice title="暂时无法删除原型"
      description={`其他成员已在「${project.name}」中上传或编辑过文档。为保留团队的协作成果，您可以直接更新原型，已有文档会完整保留。`}
      cancelLabel="知道了" confirmLabel="更新原型" onCancel={onClose} onConfirm={onUpdate} />;
  }
  return <ConfirmDialog open title={`将“${project.name}”移入回收站？`}
    description="回收期间原型和分享链接将暂停访问。有删除权限的人可以从回收站恢复。"
    busy={phase === "deleting"} confirmLabel={phase === "deleting" ? "正在移入…" : "移入回收站"}
    onCancel={onClose} onConfirm={() => void remove()} />;
}
