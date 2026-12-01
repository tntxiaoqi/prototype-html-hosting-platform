"use client";

import { Bell, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { withBasePath } from "@/lib/app-path";
import styles from "./project-follow.module.css";

const loadError = "暂时无法加载原型关注状态";

export function useProjectFollows() {
  const [projectIds, setProjectIds] = useState<Set<string> | null>(null);
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(withBasePath("/api/project-follows"), {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 409 || controller.signal.aborted) return;
        if (!response.ok) throw new Error(loadError);
        const { projectIds } = await response.json();
        if (!Array.isArray(projectIds) || projectIds.some((id) => typeof id !== "string")) {
          throw new Error(loadError);
        }
        if (!controller.signal.aborted) setProjectIds(new Set(projectIds));
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [loadAttempt]);

  async function toggle(projectId: string) {
    if (!projectIds || pendingIds.has(projectId)) return;
    const following = projectIds.has(projectId);
    setError("");
    setPendingIds((ids) => new Set(ids).add(projectId));
    try {
      const response = await fetch(withBasePath(`/api/projects/${encodeURIComponent(projectId)}/follow`), {
        method: following ? "DELETE" : "PUT",
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.following !== "boolean") {
        throw new Error(result?.message || (following ? "无法取消关注，请重试" : "无法关注原型，请重试"));
      }
      setProjectIds((ids) => {
        const next = new Set(ids);
        if (result.following) next.add(projectId);
        else next.delete(projectId);
        return next;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试");
    } finally {
      setPendingIds((ids) => {
        const next = new Set(ids);
        next.delete(projectId);
        return next;
      });
    }
  }

  function retryLoad() {
    setLoadFailed(false);
    setLoadAttempt((attempt) => attempt + 1);
  }

  return { projectIds, pendingIds, error, toggle, loadFailed, retryLoad };
}

type FollowState = ReturnType<typeof useProjectFollows>;

export function ProjectFollowButton({ projectId, state, table = false }: {
  projectId: string;
  state: FollowState;
  table?: boolean;
}) {
  if (!state.projectIds) return null;
  const following = state.projectIds.has(projectId);
  const pending = state.pendingIds.has(projectId);
  const Icon = following ? BellRing : Bell;
  return (
    <button
      className={`project-follow-button ${styles.button}${table ? " icon-button" : ""}`}
      type="button"
      title={following ? "取消关注" : "关注原型"}
      aria-label="关注原型"
      aria-pressed={following}
      aria-disabled={pending}
      onClick={() => void state.toggle(projectId)}
    >
      <Icon size={16} aria-hidden="true" />
      {table ? null : <span className="action-label">{following ? "已关注" : "关注"}</span>}
    </button>
  );
}

export function ProjectFollowFeedback({ state }: { state: FollowState }) {
  if (state.loadFailed) return (
    <div className={`inline-error ${styles.feedback}`} role="alert">
      {loadError}
      <button className="ui-button ui-button-sm" type="button" onClick={state.retryLoad}>重试</button>
    </div>
  );
  return state.error ? <div className="inline-error" role="alert">{state.error}</div> : null;
}
