"use client";

import { Copy, ExternalLink, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { copyText } from "@/lib/client-clipboard";
import { toDatetimeLocalValue } from "@/lib/datetime-local";
import type { DocumentShareSettings } from "@/lib/project-document-share-types";
import { formatShareDetails } from "@/lib/share-details";
import styles from "./project-documents.module.css";

export function ProjectDocumentShareDialog({ documentName, endpoint, onClose }: {
  documentName: string;
  endpoint: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [saved, setSaved] = useState<DocumentShareSettings>();
  const [enabled, setEnabled] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setSaved(data);
      setEnabled(data.enabled);
      setExpiresAt(toDatetimeLocalValue(data.expiresAt));
      setPassword(data.password);
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "无法读取分享设置，请重试。");
    });
    return () => controller.abort();
  }, [endpoint]);

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(enabled ? { enabled, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null, password } : { enabled }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setSaved(data);
      setExpiresAt(toDatetimeLocalValue(data.expiresAt));
      setPassword(data.password);
      setMessage(data.enabled ? "分享设置已保存" : "分享已关闭");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法保存分享设置，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const shareUrl = enabled && saved?.enabled ? saved.url : null;
  const shareDetails = shareUrl && formatShareDetails({
    name: documentName, shareExpiresAt: saved!.expiresAt, sharePassword: saved!.password,
  }, shareUrl, "文档名称");

  async function copyShare() {
    if (!shareDetails) return;
    setError("");
    try {
      if (!await copyText(shareDetails)) throw new Error("复制失败");
      setMessage("分享信息已复制");
    } catch {
      setError("浏览器未授权复制，请手动选择分享信息。");
    }
  }

  return (
    <dialog ref={dialog} className={`modal ${styles.shareDialog}`} aria-labelledby={titleId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <header className="modal-header">
          <h2 className="modal-title" id={titleId}>分享设置</h2>
          <button className="icon-button" type="button" aria-label="关闭" disabled={busy} onClick={onClose}><X size={18} /></button>
        </header>
        <div className="modal-body dialog-form">
          <div className="share-switch-row">
            <div><b>开启分享链接</b><p>获得链接的人员可只读查看当前文档。</p></div>
            <button className={`toggle-switch${enabled ? " is-on" : ""}`} type="button" role="switch"
              aria-label="开启分享" aria-checked={enabled} disabled={busy || !saved} onClick={() => setEnabled(!enabled)} />
          </div>
          {enabled && (
            <>
              <label className="form-field">
                <span className="form-label">截止时间</span>
                <input className="ui-input" type="datetime-local" value={expiresAt} disabled={busy}
                  onChange={(event) => setExpiresAt(event.target.value)} />
                <span className="field-help">留空表示永久有效</span>
              </label>
              <label className="form-field">
                <span className="form-label">访问密码</span>
                <input className="ui-input" type="text" value={password} maxLength={64} disabled={busy}
                  placeholder="留空表示无需密码" onChange={(event) => setPassword(event.target.value)} />
              </label>
              {shareUrl && (
                <div className="form-field">
                  <div className="share-details-heading">
                    <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="ui-button ui-button-sm">
                      <ExternalLink size={14} aria-hidden="true" />打开分享链接
                    </a>
                    <button className="ui-button ui-button-sm" type="button" onClick={() => void copyShare()}>
                      <Copy size={14} aria-hidden="true" />复制分享信息
                    </button>
                  </div>
                  <pre className="share-details-preview">{shareDetails}</pre>
                </div>
              )}
            </>
          )}
          {!saved && !error && <p role="status">正在加载分享设置…</p>}
          {error && <p className="field-error" role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
        </div>
        <footer className="modal-footer">
          <button className="ui-button" type="button" disabled={busy} onClick={onClose}>关闭</button>
          <button className="ui-button ui-button-primary" type="submit" disabled={busy || !saved}>
            {busy ? "正在保存…" : "保存分享设置"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
