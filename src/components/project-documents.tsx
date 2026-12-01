"use client";

import { ArrowLeft, Bell, BellOff, ClipboardCopy, FilePlus, FileText, History, Link2, Pencil, Trash2, Upload } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PagePanel } from "@/components/page-panel";
import { withBasePath } from "@/lib/app-path";
import { copyText } from "@/lib/client-clipboard";
import {
  documentKinds, documentKindLabels, documentNameKey, maxDocumentBytes,
  type DocumentDetail, type DocumentFormat, type DocumentKind, type DocumentList, type DocumentSummary,
} from "@/lib/project-document-types";
import styles from "./project-documents.module.css";

const Markdown = dynamic(() => import("./project-document-markdown"), {
  ssr: false,
  loading: () => <p role="status" className={styles.muted}>正在加载 Markdown…</p>,
});

const dateTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
const draftWarning = "文档有未保存的修改。确定放弃草稿吗？";
const documentFilters = ["all", ...documentKinds] as const;

type DocumentFilter = (typeof documentFilters)[number];
type DraftFields = { name: string; kind: DocumentKind; markdown: string; format: DocumentFormat; externalUrl: string | null };
type VersionTarget = { id: string; version: number };
type Draft = (DraftFields & { mode: "upload" | "create" }) | (DraftFields & { mode: "edit"; original: DocumentDetail });
type Confirmation = {
  title: string;
  description: string;
  label: string;
  apply: () => Promise<void>;
};
type Conflict = { id: string; latest?: DocumentDetail };

class DocumentRequestError extends Error {
  constructor(readonly status: number, readonly response: {
    message?: string;
    code?: string;
    documentId?: string;
    currentVersion?: number;
  } | null) {
    super(response?.message || "文档操作失败，请重试。");
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new DocumentRequestError(response.status, data);
  return data as T;
}

function documentPath(endpoint: string, id: string) {
  return `${endpoint}/${encodeURIComponent(id)}`;
}

function filterDocuments(documents: DocumentSummary[], filter: DocumentFilter) {
  return filter === "all" ? documents : documents.filter((item) => item.kind === filter);
}

export function ProjectDocuments({ projectId, initialDocumentId, workspace }: {
  projectId: string;
  initialDocumentId?: string;
  workspace: "/projects" | "/admin/projects";
}) {
  const endpoint = withBasePath(`/api/projects/${encodeURIComponent(projectId)}/documents`);
  const fileInput = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<DocumentList | null>(null);
  const [filter, setFilter] = useState<DocumentFilter>("all");
  const [selected, setSelected] = useState(initialDocumentId);
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [archived, setArchived] = useState<DocumentDetail | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const busy = saving || imageBusy;
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [listAttempt, setListAttempt] = useState(0);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const shownDocument = archived ?? detail;
  const visibleDocuments = filterDocuments(list?.documents ?? [], filter);
  const matchingUpload = draft?.mode === "upload"
    ? list?.documents.find((document) => document.format !== "link" && documentNameKey(document.name) === documentNameKey(draft.name))
    : undefined;
  const dirty = Boolean(draft && (
    draft.mode !== "edit" || draft.markdown !== draft.original.markdown
    || draft.kind !== draft.original.kind || draft.name !== draft.original.name || draft.externalUrl !== draft.original.externalUrl
  ));

  useEffect(() => {
    const controller = new AbortController();
    request<DocumentList>(endpoint, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setList(data);
      setSelected((current) => data.documents.find(({ id }) => id === current)?.id ?? data.documents[0]?.id);
      if (initialDocumentId && !data.documents.some(({ id }) => id === initialDocumentId)) {
        setMessage("此文档已删除或当前无法访问。");
      }
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setListError(cause.message);
    });
    return () => controller.abort();
  }, [endpoint, initialDocumentId, listAttempt]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    request<DocumentDetail>(documentPath(endpoint, selected), { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) {
        setDetail(data);
        setDetailError("");
      }
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setDetailError(cause.message);
    });
    return () => controller.abort();
  }, [endpoint, selected, detailAttempt]);

  useEffect(() => {
    if (!dirty) return;
    const preventUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const guardLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.download || link.target === "_blank") return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      if (destination.pathname === window.location.pathname && destination.search === window.location.search) return;
      if (!window.confirm(draftWarning)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", preventUnload);
    document.addEventListener("click", guardLink, true);
    return () => {
      window.removeEventListener("beforeunload", preventUnload);
      document.removeEventListener("click", guardLink, true);
    };
  }, [dirty]);

  function updateLink(id?: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("document", id);
    else url.searchParams.delete("document");
    window.history.replaceState(null, "", url);
  }

  function openDocument(id?: string) {
    if (busy || (dirty && !window.confirm(draftWarning))) return false;
    setDraft(null);
    setConflict(null);
    setArchived(null);
    setHistoryOpen(false);
    setError("");
    setMessage("");
    if (id !== selected) {
      setDetail(null);
      setDetailError("");
      setSelected(id);
    }
    updateLink(id);
    return true;
  }

  function changeFilter(next: DocumentFilter) {
    if (next === filter || !list) return;
    const documents = filterDocuments(list.documents, next);
    const nextId = documents.some(({ id }) => id === selected) ? selected : documents[0]?.id;
    if (nextId !== selected && !openDocument(nextId)) return;
    setFilter(next);
  }

  function includeDocumentKind(kind: DocumentKind) {
    setFilter((current) => current === "all" ? current : kind);
  }

  async function change(action: () => Promise<void>) {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "文档操作失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  function updateSummary(saved: DocumentSummary) {
    setList((current) => current && ({
      ...current,
      documents: [saved, ...current.documents.filter(({ id }) => id !== saved.id)],
    }));
  }

  function startDraft(format: DocumentFormat) {
    if (dirty && !window.confirm(draftWarning)) return;
    setConflict(null);
    setError("");
    setMessage("");
    setDraft({ mode: "create", format, name: "", kind: "other", markdown: "", externalUrl: format === "link" ? "" : null });
  }

  async function readUpload(file: File) {
    if (dirty && !window.confirm(draftWarning)) return;
    if (!/\.md$/i.test(file.name.trim()) || file.name.trim().length > 160) {
      setError("请选择文件名不超过 160 个字符的 .md 文档。");
      return;
    }
    if (file.size > maxDocumentBytes) {
      setError("Markdown 文件最大为 1 MiB。");
      return;
    }
    await change(async () => {
      const bytes = await file.arrayBuffer();
      let markdown: string;
      try {
        markdown = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {
        throw new Error("请使用 UTF-8 编码保存 Markdown 后重新上传。");
      }
      const existing = list?.documents.find(({ name, format }) => format !== "link" && documentNameKey(name) === documentNameKey(file.name));
      setConflict(null);
      setDraft({ mode: "upload", name: existing?.name ?? file.name, kind: existing?.kind ?? "other", markdown,
        format: "markdown", externalUrl: null });
    });
  }

  async function save(current: Draft, target?: VersionTarget) {
    await change(async () => {
      const { name, kind, markdown, format, externalUrl } = current;
      const expectedVersion = target?.version;
      const url = target ? documentPath(endpoint, target.id) : endpoint;
      let saved: DocumentDetail;
      try {
        saved = await request<DocumentDetail>(url, {
          method: target ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(current.mode !== "edit" || format === "link" ? { name } : {}),
            kind, format, expectedVersion, ...(format === "link" ? { externalUrl } : { markdown }),
          }),
        });
      } catch (cause) {
        if (cause instanceof DocumentRequestError && cause.status === 409 && cause.response?.code === "DOCUMENT_EXISTS"
          && cause.response.documentId && cause.response.currentVersion) {
          if (current.mode === "upload") {
            requireReplacement(current, { id: cause.response.documentId, version: cause.response.currentVersion });
          } else {
            setError("已有同名 Markdown 文档，请使用其他文件名。");
          }
          return;
        }
        if (cause instanceof DocumentRequestError && cause.response?.code === "DOCUMENT_CONFLICT") {
          const latest = cause.response.currentVersion;
          const documentId = cause.response.documentId ?? target?.id;
          if (documentId) setConflict({ id: documentId });
          throw new Error(`文档${latest ? `已更新到 V${latest}` : "版本已变化"}。草稿已保留，请查看最新版本后合并修改。`);
        }
        throw cause;
      }
      setDetail(saved);
      updateSummary(saved);
      includeDocumentKind(saved.kind);
      setSelected(saved.id);
      setDetailError("");
      setArchived(null);
      setHistoryOpen(false);
      setDraft(null);
      setConflict(null);
      updateLink(saved.id);
      setMessage(expectedVersion === saved.version ? `内容无变化，仍为 V${saved.version}。` : `已保存 V${saved.version}。`);
    });
  }

  function requireReplacement(current: Draft, target: VersionTarget) {
    setConfirmation({
      title: `替换同名文档「${current.name}」？`,
      description: `将以 V${target.version} 为基准保存新版本，并保留原文档 ID 和历史版本。`,
      label: "替换并保存",
      apply: () => save(current, target),
    });
  }

  function submitDraft(current: Draft) {
    if (new TextEncoder().encode(current.markdown).byteLength > maxDocumentBytes) {
      setError("Markdown 正文最大为 1 MiB。");
      return;
    }
    if (current.mode === "edit") void save(current, current.original);
    else if (matchingUpload) requireReplacement(current, matchingUpload);
    else {
      const name = current.name.trim();
      if (!name) {
        setError(current.format === "link" ? "请填写文档标题。" : "请填写 Markdown 文件名。");
        return;
      }
      void save({ ...current, name: current.format === "markdown" && !/\.md$/i.test(name) ? `${name}.md` : name });
    }
  }

  function selectLatestVersion(latest: DocumentDetail) {
    setDraft((current) => current?.mode === "edit" ? { ...current, original: latest } : current);
    if (latest.id === selected) setDetail(latest);
    updateSummary(latest);
    setConflict(null);
    setError("");
    setMessage(`已将保存基准切换到 V${latest.version}，草稿已保留。`);
  }

  async function showVersion(document: DocumentDetail, version: number) {
    if (version === document.currentVersion) {
      setArchived(null);
      return;
    }
    await change(async () => {
      setArchived(await request<DocumentDetail>(`${documentPath(endpoint, document.id)}/versions/${version}`));
    });
  }

  function askToDelete(document: DocumentDetail, version?: number) {
    const isCurrent = version === document.currentVersion;
    const versionImpact = isCurrent ? "将显示最近保留的版本。" : "此版本将从历史记录中移除。";
    setConfirmation({
      title: `删除「${document.name}」${version === undefined ? "" : `的 V${version}`}？`,
      description: `${version === undefined ? "文档和所有保留的版本将被删除。" : versionImpact}删除记录会保留，并通知符合查看权限的关注者。`,
      label: "确认删除",
      apply: () => change(async () => {
        const path = documentPath(endpoint, document.id);
        if (version !== undefined) {
          await request(`${path}/versions/${version}`, { method: "DELETE" });
          setDetail(null);
          setArchived(null);
          setDetailError("");
          setDetailAttempt((attempt) => attempt + 1);
          const updated = await request<DocumentList>(endpoint);
          setList(updated);
          const retained = updated.documents.find(({ id }) => id === document.id);
          if (retained) includeDocumentKind(retained.kind);
          setMessage(`已删除 V${version}。`);
          return;
        }
        await request(path, { method: "DELETE" });
        const remaining = list?.documents.filter(({ id }) => id !== document.id) ?? [];
        setList((current) => current && ({ ...current, documents: remaining }));
        const nextId = filterDocuments(remaining, filter)[0]?.id;
        setSelected(nextId);
        setDetail(null);
        setDetailError("");
        setArchived(null);
        setHistoryOpen(false);
        updateLink(nextId);
        setMessage("文档已删除。");
      }),
    });
  }

  return (
    <PagePanel
      title="原型文档"
      bodyClassName={styles.scrollBody}
      actions={<Link className="ui-button" href={workspace}><ArrowLeft size={15} aria-hidden="true" />返回原型</Link>}
    >
      {listError ? (
        <div className={styles.feedback} role="alert">
          {listError}
          <button type="button" className="ui-button" onClick={() => { setListError(""); setListAttempt((attempt) => attempt + 1); }}>重试</button>
        </div>
      ) : !list ? <p role="status" className={styles.muted}>正在加载文档…</p> : (
        <>
          <div className={styles.projectHeading}>
            <h2>{list.projectName}</h2>
            {list.canEdit && (
              <>
                <input type="file" ref={fileInput} aria-label="上传 Markdown 文件" accept=".md,text/markdown"
                  hidden onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void readUpload(file);
                  }}
                />
                <div className={`${styles.actions} ${styles.creationActions}`}>
                  <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => startDraft("markdown")}>
                    <FilePlus size={15} aria-hidden="true" />新建 Markdown
                  </button>
                  <button type="button" className="ui-button" disabled={busy} onClick={() => fileInput.current?.click()}>
                    <Upload size={15} aria-hidden="true" />导入 .md
                  </button>
                  <button type="button" className="ui-button" disabled={busy} onClick={() => startDraft("link")}>
                    <Link2 size={15} aria-hidden="true" />新建链接文档
                  </button>
                </div>
              </>
            )}
          </div>
          {error && <div className={styles.feedback} role="alert">{error}</div>}
          {message && <div className={styles.success} role="status">{message}</div>}
          <div className={styles.workspace}>
            <nav className={styles.documents} aria-label="文档列表">
              <h3>文档 <span aria-live="polite">{visibleDocuments.length}</span></h3>
              <div className={styles.documentFilters} role="group" aria-label="按文档类型筛选">
                {documentFilters.map((kind) => (
                  <button className={styles.filterChoice} type="button" key={kind} disabled={busy}
                    aria-pressed={kind === filter} onClick={() => changeFilter(kind)}>
                    {kind === "all" ? "全部" : documentKindLabels[kind]}
                  </button>
                ))}
              </div>
              <div className={styles.documentList}>
                {visibleDocuments.length === 0 && (
                  <p className={styles.listEmpty}>{filter === "all" ? "暂无文档" : "此类型暂无文档"}</p>
                )}
                {visibleDocuments.map((item) => (
                  <button className={styles.documentChoice} type="button" disabled={busy}
                    aria-current={item.id === selected ? "true" : undefined} key={item.id}
                    onClick={() => openDocument(item.id)}>
                    {item.format === "link" ? <Link2 size={17} aria-hidden="true" /> : <FileText size={17} aria-hidden="true" />}
                    <span className={styles.documentRow}>
                      <strong>{item.name}</strong>
                      <span className={styles.meta}>{documentKindLabels[item.kind]} · V{item.version}</span>
                      <span className={styles.meta}>{item.editedBy} · <time dateTime={item.editedAt}>{dateTime.format(new Date(item.editedAt))}</time></span>
                    </span>
                  </button>
                ))}
              </div>
            </nav>

            <section className={styles.content} aria-label="文档内容">
              {draft ? (
                <>
                  <header className={styles.detailHeading}>
                    <div>
                      <p className={styles.eyebrow}>{draft.mode === "upload" ? "上传预览" : draft.mode === "edit" ? `编辑 · 基于 V${draft.original.version}` : ""}</p>
                      <h3>{draft.mode === "create" ? (draft.format === "link" ? "新建链接文档" : "新建 Markdown") : draft.name}</h3>
                    </div>
                    <div className={styles.actions}>
                      <button type="button" className="ui-button" disabled={busy} onClick={() => {
                        if (dirty && !window.confirm(draftWarning)) return;
                        setDraft(null);
                        setConflict(null);
                        setError("");
                      }}>取消编辑</button>
                      <button type="button" className="ui-button ui-button-primary" disabled={busy || Boolean(conflict)} onClick={() => submitDraft(draft)}>
                        {saving ? "正在保存…" : draft.mode === "create" ? "创建文档" : "保存为新版本"}
                      </button>
                    </div>
                  </header>
                  {conflict && (
                    <div className={styles.conflict}>
                      {conflict.latest ? (
                        <>
                          <div className={styles.detailHeading}>
                            <h4>服务器版本 V{conflict.latest.version}</h4>
                            <button type="button" className="ui-button" onClick={() => {
                              if (conflict.latest) selectLatestVersion(conflict.latest);
                            }}>以此版本为保存基准</button>
                          </div>
                          <p className={styles.muted}>核对下方正文后，可继续编辑当前草稿。</p>
                          <pre>{conflict.latest.format === "link"
                            ? `${conflict.latest.name}\n${conflict.latest.externalUrl}` : conflict.latest.markdown}</pre>
                        </>
                      ) : <button type="button" className="ui-button" disabled={busy} onClick={() => void change(async () => {
                        const latest = await request<DocumentDetail>(documentPath(endpoint, conflict.id));
                        setConflict({ id: latest.id, latest });
                      })}>查看最新版本</button>}
                    </div>
                  )}
                  {matchingUpload && (
                    <p className={styles.replaceNotice}>保存后将替换「{matchingUpload.name}」的当前版本 V{matchingUpload.version}，并保留历史版本。</p>
                  )}
                  <div className={styles.fields}>
                    {(draft.mode === "create" || draft.format === "link") && (
                      <label className={styles.textField}>
                        {draft.format === "link" ? "文档标题" : "Markdown 文件名"}
                        <input className={styles.field} value={draft.name} maxLength={160} disabled={busy}
                          onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                      </label>
                    )}
                    {draft.format === "link" && (
                      <label className={styles.textField}>
                        文档链接
                        <input className={styles.field} type="url" value={draft.externalUrl ?? ""} maxLength={2048} disabled={busy}
                          onChange={(event) => setDraft({ ...draft, externalUrl: event.target.value })} />
                      </label>
                    )}
                    <label className={styles.kindField}>
                      文档类型
                      <select value={draft.kind} className={styles.field} disabled={busy}
                        onChange={(event) => setDraft({ ...draft, kind: event.target.value as DocumentKind })}>
                        {documentKinds.map((kind) => <option key={kind} value={kind}>{documentKindLabels[kind]}</option>)}
                      </select>
                    </label>
                  </div>
                  {draft.format !== "link" && (
                    <div className={styles.editor}>
                      <Markdown markdown={draft.markdown} disabled={saving} imageEndpoint={`${endpoint}/images`}
                        onImageBusy={setImageBusy} onChange={(markdown) => setDraft((current) => current && ({ ...current, markdown }))} />
                    </div>
                  )}
                </>
              ) : detailError ? (
                <div className={styles.feedback} role="alert">
                  {detailError}
                  <button type="button" className="ui-button" onClick={() => { setDetailError(""); setDetailAttempt((attempt) => attempt + 1); }}>重试</button>
                </div>
              ) : shownDocument && detail ? (
                <>
                  <header className={styles.detailHeading}>
                    <div>
                      <h3>{shownDocument.name}</h3>
                      <div className={styles.metadata}>
                        <span>{documentKindLabels[shownDocument.kind]}</span>
                        <span className={styles.version}>V{shownDocument.version}</span>
                        <span>{shownDocument.version === detail.currentVersion ? "当前版本" : "历史版本"}</span>
                        <span>{shownDocument.editedBy} · <time dateTime={shownDocument.editedAt}>{dateTime.format(new Date(shownDocument.editedAt))}</time></span>
                      </div>
                    </div>
                    <div className={styles.actions}>
                      {list.canEdit && !archived && (
                        <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => {
                          setDraft({ ...detail, mode: "edit", original: detail });
                          setError("");
                          setMessage("");
                        }}><Pencil size={14} aria-hidden="true" />编辑</button>
                      )}
                      {archived && (
                        <button type="button" className="ui-button" disabled={busy} onClick={() => setArchived(null)}>返回当前版本</button>
                      )}
                      <button type="button" className="ui-button" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>
                        <History size={15} aria-hidden="true" />版本历史
                      </button>
                      <button type="button" className="ui-button" disabled={busy} onClick={() => void change(async () => {
                        const state = await request<{ following: boolean }>(`${documentPath(endpoint, detail.id)}/follow`, { method: detail.following ? "DELETE" : "PUT" });
                        setDetail({ ...detail, ...state });
                        setList((current) => current && ({
                          ...current,
                          documents: current.documents.map((item) => item.id === detail.id ? { ...item, ...state } : item),
                        }));
                        setMessage(state.following ? "已关注文档。绑定钉钉后可接收更新通知。" : "已取消关注文档。");
                      })}>
                        {detail.following ? <BellOff size={15} aria-hidden="true" /> : <Bell size={15} aria-hidden="true" />}
                        {detail.following ? "取消关注" : "关注文档"}
                      </button>
                      <button type="button" className="ui-button" disabled={busy} onClick={() => void change(async () => {
                        if (!await copyText(detail.id)) throw new Error("无法复制文档 ID，请重试。");
                        setMessage("文档 ID 已复制。");
                      })}><ClipboardCopy size={15} aria-hidden="true" />复制文档 ID</button>
                      {detail.canDelete && (
                        <button type="button" className="ui-button ui-button-danger" disabled={busy} onClick={() => askToDelete(detail)}>
                          <Trash2 size={15} aria-hidden="true" />删除文档
                        </button>
                      )}
                    </div>
                  </header>
                  {historyOpen && (
                    <section className={styles.history} aria-label="历史版本">
                      <ol>
                        {detail.versions.map((version) => (
                          <li key={version.version}>
                            <button type="button" className="ui-button ui-button-sm" disabled={busy}
                              aria-current={shownDocument.version === version.version ? "true" : undefined}
                              onClick={() => void showVersion(detail, version.version)}>查看 V{version.version}</button>
                            <span>{version.version === detail.currentVersion && "当前 · "}{version.editedBy} · <time dateTime={version.editedAt}>{dateTime.format(new Date(version.editedAt))}</time></span>
                            {detail.canDelete && detail.versions.length > 1 && (
                              <button type="button" className="ui-button ui-button-sm ui-button-danger" disabled={busy}
                                onClick={() => askToDelete(detail, version.version)}>删除 V{version.version}</button>
                            )}
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}
                  <div className={styles.preview}>
                    {shownDocument.format === "link" && shownDocument.externalUrl ? (
                      <div className={styles.externalLink}>
                        <strong>{shownDocument.name}</strong>
                        <a href={shownDocument.externalUrl} target="_blank" rel="noopener noreferrer">
                          {shownDocument.externalUrl}
                        </a>
                      </div>
                    ) : shownDocument.markdown.trim() ? <Markdown markdown={shownDocument.markdown} /> : <p className={styles.muted}>此版本正文为空。</p>}
                  </div>
                </>
              ) : (
                <div className={styles.empty}>
                  <FileText size={28} aria-hidden="true" />
                  <p role="status">{selected ? "正在加载文档…" : filter !== "all" ? "试试其他文档类型。" : "此原型暂无文档。"}</p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
      {confirmation && <ConfirmDialog open title={confirmation.title} description={confirmation.description}
        confirmLabel={confirmation.label} onCancel={() => setConfirmation(null)} onConfirm={() => {
          setConfirmation(null);
          void confirmation.apply();
        }}
      />}
    </PagePanel>
  );
}
