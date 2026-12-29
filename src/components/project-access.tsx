"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { UsersRound, X } from "lucide-react";
import { withBasePath } from "@/lib/app-path";
import type { AccessAction, AccessDetail, AccessRequest, LockedProject } from "@/lib/project-access-types";
import styles from "./project-access.module.css";

const format = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const statusNames = { pending: "待审批", approved: "已通过", rejected: "已拒绝", revoked: "已撤销" };

export function AccessDialog({ title, children, onClose, busy, className }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean; className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return createPortal(
    <dialog ref={dialog} className={`${styles.dialog}${className ? ` ${className}` : ""}`} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <header className="modal-header">
        <h2 className="modal-title" id={titleId}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="关闭"><X size={18} /></button>
      </header>
      {children}
    </dialog>, document.body,
  );
}

function Reason({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="form-field">
    <span className="form-label">{label}（选填）</span>
    <textarea className={`ui-input ${styles.reason}`} maxLength={200} rows={3} placeholder="最多 200 字"
      value={value} onChange={(event) => onChange(event.target.value)} />
  </label>;
}

async function accessFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(withBasePath(path), { cache: "no-store", ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "操作失败，请刷新后重试");
  return result;
}

export function RequestAccessDialog({ project, applicant, onClose, onSubmit }: {
  project: LockedProject; applicant: { name: string; departmentName: string };
  onClose: () => void; onSubmit: (request: AccessRequest) => void;
}) {
  const router = useRouter();
  const pending = project.requestStatus === "pending";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (pending || busy) return;
    setBusy(true);
    try {
      const { request } = await accessFetch<{ request: AccessRequest }>(`/api/projects/${project.id}/access-requests`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }),
      });
      onSubmit(request);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "提交失败，请重试");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return <AccessDialog title={pending ? "申请中" : "申请查看"} onClose={onClose} busy={busy}>
    <div className={`modal-body dialog-form ${styles.requestBody}`}>
      <div className={styles.project}>
        <strong>{project.name}</strong>
        <dl className={styles.people}>
          <dt>上传者</dt><dd>{project.ownerName} · {project.departmentName}</dd>
          <dt>申请人</dt><dd>{applicant.name} · {applicant.departmentName}</dd>
        </dl>
      </div>
      {pending ? <p>申请已提交，请等待审批。处理结果将通过站内信和已绑定的钉钉通知你。</p> : <>
        <Reason label="申请理由" value={reason} onChange={setReason} />
        <p className={styles.hint}>通过后可查看所有版本、协作文档、批注、下载和设置分享。授权长期有效，管理者可随时撤销。</p>
      </>}
      {error && <div role="alert" className="field-error">{error}</div>}
    </div>
    <footer className="modal-footer">
      <button type="button" className="ui-button" onClick={onClose} disabled={busy}>取消</button>
      {pending ? <Link className="ui-button ui-button-primary" href={`/notifications/access/${project.requestId}`}>查看申请详情</Link>
        : <button type="button" className="ui-button ui-button-primary" onClick={() => void submit()} disabled={busy}>
          {busy ? "提交中…" : "提交申请"}
        </button>}
    </footer>
  </AccessDialog>;
}

function Decisions({ item, onRefresh }: { item: AccessRequest; onRefresh: () => void }) {
  const [confirm, setConfirm] = useState<"reject" | "revoke" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: AccessAction) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await accessFetch(`/api/access-requests/${item.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, reason }),
      });
      setConfirm(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "处理失败，请重试");
    } finally {
      setBusy(false);
      onRefresh();
    }
  }
  return <div className={styles.decisions}>
    {confirm === "reject" && <Reason label="拒绝原因" value={reason} onChange={setReason} />}
    {confirm === "revoke" && <p>确认撤销 {item.requesterName} 的个人授权？已有部门权限会保留。</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    <div className={styles.actions}>
      {confirm ? <>
        <button type="button" className="ui-button" disabled={busy} onClick={() => setConfirm(null)}>取消</button>
        <button type="button" className="ui-button ui-button-danger-solid" disabled={busy} onClick={() => void act(confirm)}>
          {confirm === "reject" ? "确认拒绝" : "确认撤销"}
        </button>
      </> : item.status === "pending" ? <>
        <button type="button" className="ui-button" disabled={busy} onClick={() => setConfirm("reject")}>拒绝</button>
        <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => void act("approve")}>同意</button>
      </> : <button type="button" className="ui-button" disabled={busy} onClick={() => setConfirm("revoke")}>撤销授权</button>}
    </div>
  </div>;
}

function AccessInfo({ item }: { item: AccessRequest }) {
  return <div className={styles.info}>
    <strong>{item.requesterName} · {item.departmentName}</strong>
    <span>{format.format(new Date(item.createdAt))} 申请</span>
    {item.reason && <p>申请理由　{item.reason}</p>}
    {item.decidedAt && <span>{item.decidedByName} 于 {format.format(new Date(item.decidedAt))}
      {item.status === "rejected" ? " 拒绝申请" : " 同意申请"}</span>}
    {item.rejectionReason && <p>拒绝原因　{item.rejectionReason}</p>}
    {item.revokedAt && <span>{item.revokedByName} 于 {format.format(new Date(item.revokedAt))} 撤销授权</span>}
  </div>;
}

export function AccessReview({ detail }: { detail: AccessDetail }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => router.refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [router]);
  return <article className={styles.review}>
    <h2>{detail.projectName} <span className="status-tag status-tag-primary">{statusNames[detail.status]}</span></h2>
    <AccessInfo item={detail} />
    {detail.canManage && detail.status === "pending" &&
      <Decisions item={detail} onRefresh={() => router.refresh()} />}
    <div className={styles.actions}>
      <Link href="/admin/projects" className="ui-button">部门原型</Link>
      {detail.openUrl && <a href={detail.openUrl} className="ui-button ui-button-primary" target="_blank" rel="noreferrer">打开原型</a>}
    </div>
  </article>;
}

function ManagerDialog({ projectId, name, onClose }: { projectId: string; name: string; onClose: () => void }) {
  const [tab, setTab] = useState<"pending" | "approved">("pending");
  const [requests, setRequests] = useState<AccessRequest[] | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    accessFetch<{ requests: AccessRequest[] }>(`/api/projects/${projectId}/access-requests`, { signal: controller.signal })
      .then((data) => { setRequests(data.requests); setError(""); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [projectId, revision]);
  const visible = requests?.filter((item) => item.status === tab);
  return <AccessDialog title="授权管理" onClose={onClose}>
    <div className="modal-body dialog-form">
      <strong>{name}</strong>
      <div className={styles.tabs}>
        {(["pending", "approved"] as const).map((value) => (
          <button type="button" key={value} className={`ui-button${tab === value ? " ui-button-primary" : ""}`}
            aria-pressed={tab === value} onClick={() => setTab(value)}>
            {value === "pending" ? "待审批" : "已授权"} {requests?.filter((item) => item.status === value).length}
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="field-error">{error}</p>
        : !visible ? <p>加载中…</p> : visible.length ? visible.map((item) => (
          <section className={styles.item} key={item.id}>
            <AccessInfo item={item} />
            <Decisions item={item} onRefresh={() => setRevision((n) => n + 1)} />
          </section>
        )) : <p className={styles.hint}>{tab === "pending" ? "暂无待审批申请" : "暂无个人授权"}</p>}
    </div>
  </AccessDialog>;
}

export function AccessManager({ projectId, name }: { projectId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" title="授权管理" aria-label="授权管理" onClick={() => setOpen(true)}>
      <UsersRound aria-hidden="true" /><span className="action-label">授权</span>
    </button>
    {open && <ManagerDialog projectId={projectId} name={name} onClose={() => setOpen(false)} />}
  </>;
}
