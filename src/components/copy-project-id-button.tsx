"use client";

import { Copy } from "lucide-react";
import { copyText } from "@/lib/client-clipboard";

export function CopyProjectIdButton({
  projectId, onMessage, table = false,
}: {
  projectId: string;
  onMessage: (message: string) => void;
  table?: boolean;
}) {
  async function copy() {
    const copied = await copyText(projectId).catch(() => false);
    onMessage(copied ? "原型 ID 已复制" : "复制失败，请检查浏览器的剪贴板权限");
  }

  return (
    <button
      className={table ? "icon-button" : "copy-project-id-button"}
      type="button"
      title="复制原型 ID"
      aria-label="复制原型 ID"
      onClick={() => void copy()}
    >
      <Copy size={16} aria-hidden="true" />
      {table ? null : <span className="action-label">复制 ID</span>}
    </button>
  );
}
