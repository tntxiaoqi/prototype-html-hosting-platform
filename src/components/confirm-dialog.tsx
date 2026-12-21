"use client";

import { useEffect, useId, useRef } from "react";
import { AlertTriangle, Info, X } from "lucide-react";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认删除",
  cancelLabel = "取消",
  notice = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string | null;
  cancelLabel?: string;
  notice?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (!busy && event.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [busy, onCancel, open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={(event) => !busy && event.target === event.currentTarget && onCancel()}>
      <section className="modal confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
        <header className="modal-header">
          <h2 className="modal-title" id={titleId}>{notice ? "删除提示" : "确认操作"}</h2>
          <button className="icon-button" type="button" title="关闭" aria-label="关闭" disabled={busy} onClick={onCancel}><X size={18} /></button>
        </header>
        <div className="modal-body confirm-dialog-body">
          {notice ? <span className="confirm-dialog-icon notice"><Info size={22} /></span>
            : <span className="confirm-dialog-icon"><AlertTriangle size={22} /></span>}
          <div><h3>{title}</h3><p id={descriptionId}>{description}</p></div>
        </div>
        <footer className="modal-footer">
          <button className="ui-button" type="button" ref={cancelRef} disabled={busy} onClick={onCancel}>{cancelLabel}</button>
          {confirmLabel && <button className={`ui-button ${notice ? "ui-button-primary" : "ui-button-danger-solid"}`} type="button" disabled={busy} onClick={onConfirm}>{confirmLabel}</button>}
        </footer>
      </section>
    </div>
  );
}
