"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { withBasePath } from "@/lib/app-path";

type PendingRequest = {
  id: string;
  projectId: string;
  projectName?: string;
  targetVersion: number;
  requestedByName: string;
};

export function ProjectLockPrompt() {
  const [requests, setRequests] = useState<PendingRequest[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(withBasePath("/api/lock-requests/pending"), { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { requests?: PendingRequest[] } | null) => {
        if (controller.signal.aborted || !data?.requests?.length) return;
        setRequests(data.requests);
        setSelected(data.requests.map((item) => item.id));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (!requests.length) return null;

  async function respond(action: "confirm" | "reject") {
    setBusy(true);
    setError("");
    try {
      const targets = requests.filter((item) => selected.includes(item.id));
      const results = await Promise.all(targets.map(async (item) => {
        const response = await fetch(withBasePath(`/api/projects/${encodeURIComponent(item.projectId)}/lock-requests/${encodeURIComponent(item.id)}`), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "处理失败");
        return item.id;
      }));
      setRequests((current) => current.filter((item) => !results.includes(item.id)));
      setSelected([]);
      window.dispatchEvent(new Event("notifications-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "处理失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="project-lock-prompt-title">
        <header className="modal-header">
          <h2 className="modal-title" id="project-lock-prompt-title">待确认的开发版本</h2>
        </header>
        <div className="modal-body">
          <p>以下原型需要你确认开发版本，确认完成后所有负责人才能开始按该版本开发。</p>
          <div className="notification-lock-prompt-list">
            {requests.map((item) => (
              <label key={item.id} className="notification-lock-prompt-item">
                <input
                  type="checkbox"
                  checked={selected.includes(item.id)}
                  onChange={(event) => setSelected((current) => event.target.checked
                    ? [...current, item.id] : current.filter((id) => id !== item.id))}
                />
                <span><b>{item.projectName ?? item.projectId}</b> · V{item.targetVersion}<small>发起人：{item.requestedByName}</small></span>
              </label>
            ))}
          </div>
          {error ? <p className="field-error" role="alert">{error}</p> : null}
        </div>
        <footer className="modal-footer">
          <button className="ui-button" type="button" disabled={busy} onClick={() => setRequests([])}><X size={14} />稍后处理</button>
          <button className="ui-button" type="button" disabled={busy || !selected.length} onClick={() => void respond("reject")}>拒绝所选</button>
          <button className="ui-button ui-button-primary" type="button" disabled={busy || !selected.length} onClick={() => void respond("confirm")}><Check size={14} />确认所选</button>
        </footer>
      </section>
    </div>
  );
}
