"use client";

import { format } from "date-fns";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Eye, FileCode2, LoaderCircle, Pencil, Search, Trash2, UploadCloud, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PagePanel } from "@/components/page-panel";
import { PrototypeUploadPicker, PrototypeUploadProgressBar } from "@/components/prototype-upload-picker";
import { SuccessMessage } from "@/components/success-message";
import { withBasePath } from "@/lib/app-path";
import {
  appendPrototypeUpload, FOLDER_PACKING_COMPLETE_PERCENT, uploadPrototypeForm,
  type PrototypeUploadProgress, type PrototypeUploadSelection,
} from "@/lib/prototype-upload-client";
import { TEMPLATE_MAX_FILE_BYTES, type TemplateSummary } from "@/lib/template-types";
import styles from "./template-square.module.css";

const sourceLabels: Record<TemplateSummary["sourceKind"], string> = {
  html: "HTML",
  zip: "ZIP",
  rar: "RAR",
  folder: "项目文件夹",
};

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type TemplateAction = { kind: "upload" } | { kind: "edit" | "replace"; template: TemplateSummary };

function TemplateFormDialog({ action, onClose, onSaved }: {
  action: TemplateAction;
  onClose: () => void;
  onSaved: (template: TemplateSummary) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [selection, setSelection] = useState<PrototypeUploadSelection | null>(null);
  const [progress, setProgress] = useState<PrototypeUploadProgress | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(action.kind === "upload" ? "" : action.template.name);
  const [description, setDescription] = useState(action.kind === "upload" ? "" : action.template.description);
  const [error, setError] = useState("");
  const edit = action.kind === "edit";
  const replace = action.kind === "replace";
  const title = edit ? "编辑模板" : replace ? "更新模板文件" : "上传模板";

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || (edit ? !name.trim() : !selection)) return;
    if (selection && selection.size > TEMPLATE_MAX_FILE_BYTES) {
      setError("模板文件和解压后的内容最多支持 50 MiB");
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      if (action.kind === "edit") {
        const response = await fetch(withBasePath(`/api/templates/${action.template.id}`), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, description }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.template) throw new Error(result?.message || "模板编辑失败，请稍后重试");
        onSaved(result.template);
        return;
      }
      if (!selection) return;

      setProgress({ phase: selection.kind === "folder" ? "packing" : "uploading", percent: 0 });
      const form = new FormData();
      if (!replace) {
        form.set("name", name);
        form.set("description", description);
      }
      if (selection.kind === "folder") form.set("sourceKind", "folder");
      await appendPrototypeUpload(form, selection, setProgress);
      const target = action.kind === "replace" ? `/api/templates/${action.template.id}/file` : "/api/templates";
      const { template } = await uploadPrototypeForm<{ template: TemplateSummary }>(
        withBasePath(target), form, setProgress,
        selection.kind === "folder" ? FOLDER_PACKING_COMPLETE_PERCENT : 0,
      );
      onSaved(template);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : `${title}失败，请稍后重试`);
    } finally {
      submitting.current = false;
      setSaving(false);
      setProgress(null);
    }
  }

  return (
    <dialog
      className={styles.uploadDialog}
      ref={dialog}
      aria-labelledby="template-upload-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting.current) onClose();
      }}
    >
      <form className="modal" onSubmit={(event) => void submit(event)}>
        <header className="modal-header">
          <h2 className="modal-title" id="template-upload-title">{title}</h2>
          <button type="button" className="icon-button" aria-label="关闭" onClick={onClose} disabled={saving}>
            <X size={18} />
          </button>
        </header>
        <div className="modal-body dialog-form">
          {!edit && (
            <>
              <PrototypeUploadPicker
                selection={selection}
                onChange={setSelection}
                onError={setError}
                selectedHint={replace ? "更新成功后可查看和下载新文件" : "上传后可在广场查看和下载"}
                disabled={saving}
              />
              <small className={styles.fileInfo}>原文件和解压后的内容均限 50 MiB。</small>
              {progress && <PrototypeUploadProgressBar progress={progress} />}
            </>
          )}
          {!replace && (
            <>
              <label className="form-field">
                <span className="form-label">模板名称</span>
                <input className="ui-input" value={name} onChange={(event) => setName(event.target.value)}
                  placeholder={edit ? undefined : selection?.suggestedName || "留空则使用文件名"}
                  required={edit} maxLength={80} disabled={saving} />
              </label>
              <label className="form-field">
                <span className="form-label">模板简介</span>
                <textarea className="ui-textarea" value={description} onChange={(event) => setDescription(event.target.value)}
                  placeholder="选填，可说明适用场景" maxLength={500} rows={3} disabled={saving} />
              </label>
            </>
          )}
          {error && <p className={styles.error} role="alert">{error}</p>}
        </div>
        <footer className="modal-footer">
          <button className="ui-button" type="button" onClick={onClose} disabled={saving}>取消</button>
          <button className="ui-button ui-button-primary" type="submit" disabled={saving || (edit ? !name.trim() : !selection)}>
            {edit ? "保存" : replace ? "确认更新" : "确认上传"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function TemplateSquare({ templates, canManage }: { templates: TemplateSummary[]; canManage: boolean }) {
  const router = useRouter();
  const deleting = useRef(false);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<TemplateAction | null>(null);
  const [toDelete, setToDelete] = useState<TemplateSummary | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const term = search.trim().toLocaleLowerCase();
  const visible = templates.filter((template) => template.name.toLocaleLowerCase().includes(term)
    || template.description.toLocaleLowerCase().includes(term));
  const previewInterval = templates.some(({ previewStatus }) => previewStatus === "pending") ? 3_000
    : templates.some(({ previewStatus }) => previewStatus === "failed") ? 30_000 : 0;

  useEffect(() => {
    if (!previewInterval) return;
    function refreshVisible() {
      if (!document.hidden) router.refresh();
    }
    const timer = setInterval(refreshVisible, previewInterval);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [router, previewInterval]);

  async function remove(template: TemplateSummary) {
    if (deleting.current) return;
    deleting.current = true;
    setToDelete(null);
    setError("");
    try {
      const response = await fetch(withBasePath(`/api/templates/${template.id}`), { method: "DELETE" });
      if (response.status === 404) {
        router.refresh();
        return;
      }
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { message?: string } | null;
        throw new Error(result?.message || "模板删除失败，请稍后重试");
      }
      setSuccess(`已删除「${template.name}」。`);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "模板删除失败，请稍后重试");
    } finally {
      deleting.current = false;
    }
  }

  return (
    <PagePanel title="模板广场" actions={
      <div className={styles.toolbar}>
        <label className="search-box">
          <input className="ui-input" aria-label="搜索模板" placeholder="搜索模板" value={search}
            onChange={(event) => setSearch(event.target.value)} />
          <Search size={15} aria-hidden="true" />
        </label>
        {canManage && <button className="ui-button ui-button-primary" type="button" onClick={() => setAction({ kind: "upload" })}>
          <UploadCloud size={16} />上传模板
        </button>}
      </div>
    }>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {visible.length ? (
        <div className="square-grid">
          {visible.map((template, index) => (
            <article className={`prototype-card ${styles.card}`} key={template.id}>
              <Link className="prototype-preview" href={`/templates/${template.id}/preview`} prefetch={false}
                aria-label={`查看模板 ${template.name}`}>
                {template.previewUrl ? (
                  <Image src={template.previewUrl} alt="" fill sizes="(max-width: 900px) 100vw, 360px"
                    loading={index < 4 ? "eager" : "lazy"} unoptimized />
                ) : (
                  <span className={`preview-loading${template.previewStatus === "failed" ? " is-failed" : ""}`}>
                    {template.previewStatus === "failed" ? <FileCode2 size={28} aria-hidden="true" /> : <LoaderCircle size={28} aria-hidden="true" />}
                    {template.previewStatus === "failed" ? "截图暂未生成，等待重试" : "截图生成中"}
                  </span>
                )}
              </Link>
              <div className="prototype-card-body">
                <h2 className={`prototype-name ${styles.cardTitle}`} title={template.name}>{template.name}</h2>
                {template.description && <p className={styles.description}>{template.description}</p>}
                <div className="prototype-meta">
                  <span>{sourceLabels[template.sourceKind]} · {formatSize(template.fileSize)}</span>
                  <time dateTime={template.updatedAt}>{format(new Date(template.updatedAt), "yyyy-MM-dd HH:mm")} 更新</time>
                </div>
              </div>
              <div className={styles.cardActions}>
                <Link className="ui-button" href={`/templates/${template.id}/preview`} prefetch={false}><Eye size={15} />查看</Link>
                <a className="ui-button" href={withBasePath(`/api/templates/${template.id}/download`)}><Download size={15} />下载</a>
                {canManage && <>
                  <button className="ui-button" type="button" aria-label={`编辑模板 ${template.name}`}
                    onClick={() => setAction({ kind: "edit", template })}><Pencil size={15} />编辑</button>
                  <button className="ui-button" type="button" aria-label={`更新模板文件 ${template.name}`}
                    onClick={() => setAction({ kind: "replace", template })}><UploadCloud size={15} />更新文件</button>
                  <button className="ui-button ui-button-danger" type="button"
                    aria-label={`删除模板 ${template.name}`} onClick={() => setToDelete(template)}><Trash2 size={15} />删除</button>
                </>}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <FileCode2 size={42} aria-hidden="true" />
          <b>{term ? "没有匹配的模板" : "暂无模板"}</b>
        </div>
      )}
      {canManage && action && <TemplateFormDialog action={action} onClose={() => setAction(null)} onSaved={(template) => {
        setAction(null);
        if (action.kind !== "replace") setSearch("");
        const verb = action.kind === "upload" ? "上传" : action.kind === "edit" ? "编辑" : "更新";
        setSuccess(`已${verb}「${template.name}」。`);
        router.refresh();
      }} />}
      {canManage && toDelete && <ConfirmDialog open title={`删除「${toDelete.name}」`}
        description="删除后，广场中的预览和下载链接将立即失效。"
        onCancel={() => setToDelete(null)} onConfirm={() => void remove(toDelete)} />}
      <SuccessMessage message={success} onClose={() => setSuccess("")} />
    </PagePanel>
  );
}
