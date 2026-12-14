"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  Eye,
  FileCode2,
  Grid2X2,
  List,
  LoaderCircle,
  LockKeyhole,
  Clock3,
  PanelLeft,
  RefreshCw,
  Search,
  Share2,
  X,
} from "lucide-react";
import { PlatformSelect } from "@/components/platform-select";
import { Pagination } from "@/components/pagination";
import { ProjectActionBar, ProjectPreviewRetry } from "@/components/project-action-bar";
import { RequestAccessDialog } from "@/components/project-access";
import type { DirectoryProject, LockedProject } from "@/lib/project-access-types";
import { ProjectFollowFeedback, useProjectFollows } from "@/components/project-follow";
import { ProjectCollaborationSelect } from "@/components/project-multi-select";
import { ProjectTagEditor, ProjectTagFilter, ProjectTagList } from "@/components/project-tags";
import { SuccessMessage } from "@/components/success-message";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  PrototypeUploadPicker,
  PrototypeUploadProgressBar,
  type PrototypeUploadSelection,
} from "@/components/prototype-upload-picker";
import { copyText } from "@/lib/client-clipboard";
import { projectReviewPath, withBasePath } from "@/lib/app-path";
import { toDatetimeLocalValue } from "@/lib/datetime-local";
import { changedProjectShareSettings, formatShareDetails, type ProjectShareSettings } from "@/lib/share-details";
import { collectProjectTags } from "@/lib/project-tags";
import {
  appendPrototypeUpload,
  FOLDER_PACKING_COMPLETE_PERCENT,
  uploadPrototypeForm,
  type PrototypeUploadProgress,
} from "@/lib/prototype-upload-client";
import type {
  BusinessCategory,
  Department,
  PrototypeProject,
} from "@/lib/types";

type Dialog = "edit" | "tags" | "update" | "public" | "share" | null;

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function descendantIds(departments: Department[], root: string) {
  const ids = new Set([root]);
  let changed = true;
  while (changed) {
    changed = false;
    departments.forEach((item) => {
      if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) {
        ids.add(item.id);
        changed = true;
      }
    });
  }
  return ids;
}

function isInDepartment(project: DirectoryProject, departmentIds: ReadonlySet<string>) {
  return departmentIds.has(project.departmentId)
    || Boolean(project.collaborationDepartmentIds?.some((id) => departmentIds.has(id)));
}

export function AdminProjectsWorkspace({
  initialProjects,
  applicant,
  departments,
  managedDepartmentIds,
  actorId,
  canManageAllDepartments,
  categories,
  demoUrl,
  teamReview,
  canManage,
}: {
  initialProjects: DirectoryProject[];
  applicant: { name: string; departmentName: string };
  departments: Department[];
  managedDepartmentIds: string[];
  actorId: string;
  canManageAllDepartments: boolean;
  categories: BusinessCategory[];
  demoUrl: string;
  teamReview: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [projects, setProjects] = useState(initialProjects);
  const [projectsSource, setProjectsSource] = useState(initialProjects);
  const [departmentId, setDepartmentId] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [view, setView] = useState<"card" | "list">("card");
  const [page, setPage] = useState(1);
  const [cardPageSize, setCardPageSize] = useState(12);
  const [listPageSize, setListPageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [followedOnly, setFollowedOnly] = useState(false);
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [requestTargetId, setRequestTargetId] = useState<string | null>(null);
  const requestTarget = projects.find((item) => item.id === requestTargetId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [active, setActiveState] = useState<PrototypeProject | null>(null);
  const activeRef = useRef<PrototypeProject | null>(null);
  const [name, setName] = useState("");
  const [collaborationDepartmentIds, setCollaborationDepartmentIds] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [publicEnabled, setPublicEnabled] = useState(false);
  const [shareEnabled, setShareEnabled] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  const [password, setPassword] = useState<string | null>(null);
  const [uploadSelection, setUploadSelection] = useState<PrototypeUploadSelection | null>(null);
  const [uploadProgress, setUploadProgress] = useState<PrototypeUploadProgress | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [mobileDepartmentsOpen, setMobileDepartmentsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PrototypeProject | null>(null);
  const follows = useProjectFollows();
  const followedIds = follows.projectIds;

  if (projectsSource !== initialProjects) {
    setProjectsSource(initialProjects);
    setProjects(initialProjects);
  }

  useEffect(() => {
    const refreshVisits = () => router.refresh();
    window.addEventListener("focus", refreshVisits);
    return () => window.removeEventListener("focus", refreshVisits);
  }, [router]);

  function setActive(project: PrototypeProject | null) {
    activeRef.current = project;
    setActiveState(project);
  }

  const allowedDepartmentIds = useMemo(() => new Set(managedDepartmentIds), [managedDepartmentIds]);
  const departmentScopes = useMemo(() => new Map(departments.map(({ id }) =>
    [id, descendantIds(departments, id)])), [departments]);
  const departmentCounts = useMemo(() => new Map([...departmentScopes].map(([id, scope]) =>
    [id, projects.filter((project) => isInDepartment(project, scope)).length])), [departmentScopes, projects]);
  const tags = useMemo(() => collectProjectTags(projects), [projects]);
  const activeTags = useMemo(() => selectedTags.filter((tag) => tags.includes(tag)), [selectedTags, tags]);
  const visible = useMemo(() => {
    const deptIds = departmentScopes.get(departmentId);
    const keyword = search.trim().toLowerCase();
    return projects.filter((project) =>
      (!deptIds || isInDepartment(project, deptIds)) &&
      (!accessibleOnly || !project.locked) &&
      (!followedOnly || (!project.locked && followedIds?.has(project.id))) &&
      project.name.toLowerCase().includes(keyword) &&
      activeTags.every((tag) => project.tags?.includes(tag)),
    );
  }, [accessibleOnly, activeTags, departmentId, departmentScopes, followedIds, followedOnly, projects, search]);
  const pageSize = view === "card" ? cardPageSize : listPageSize;
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pagedProjects = visible.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pendingPreviewIds = pagedProjects.filter((project) => project.previewStatus === "pending")
    .map((project) => project.id).sort().join(",");
  useEffect(() => {
    if (!pendingPreviewIds) return;
    const ids = pendingPreviewIds.split(",");
    let stopped = false;
    let attempts = 0;

    const refreshPreviews = async () => {
      attempts += 1;
      const results = await Promise.all(ids.map(async (id) => {
        const response = await fetch(withBasePath(`/api/projects/${id}/preview`), { cache: "no-store" });
        if (!response.ok) return null;
        const body = await response.json();
        return { id, ...body.preview } as {
          id: string;
          status: PrototypeProject["previewStatus"];
          url: string | null;
          error: string | null;
          size: number;
          updatedAt: string;
        };
      }));
      if (stopped) return;
      const byId = new Map(results.filter((item) => item).map((item) => [item!.id, item!]));
      setProjects((items) => items.map((project) => {
        const preview = byId.get(project.id);
        if (!preview) return project;
        return {
          ...project,
          previewStatus: preview.status,
          previewUrl: preview.url,
          previewError: preview.error,
          previewSize: preview.size,
          updatedAt: preview.updatedAt,
        };
      }));
      if (attempts >= 24) window.clearInterval(timer);
    };

    const timer = window.setInterval(() => void refreshPreviews(), 2500);
    void refreshPreviews();
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [pendingPreviewIds]);

  const downloadUrl = (project: PrototypeProject) => withBasePath(`/api/projects/${project.id}/download`);
  const canManageProject = (project: PrototypeProject) => project.ownerId === actorId
    || canManageAllDepartments || (canManage && allowedDepartmentIds.has(project.departmentId));

  function projectUrl(project: PrototypeProject) {
    return teamReview ? withBasePath(projectReviewPath(project.id)) : `${demoUrl}/project/${project.publicCode}/`;
  }

  function projectLink(project: DirectoryProject, className: string, children: ReactNode, label?: string) {
    return project.locked
      ? <button type="button" className={`${className} locked-project-link`} aria-label={label}
          onClick={() => setRequestTargetId(project.id)}>{children}</button>
      : <a className={className} href={projectUrl(project)} target="_blank" rel="noreferrer" aria-label={label}>{children}</a>;
  }

  function renderRequestAction(project: LockedProject) {
    const pending = project.requestStatus === "pending";
    return <div className="project-action-bar locked-project-actions">
      <button type="button" className="ui-button" onClick={() => setRequestTargetId(project.id)}>
        {pending ? <Clock3 size={15} /> : <LockKeyhole size={15} />}
        {pending ? "申请中" : project.requestStatus === "rejected" ? "重新申请" : "申请查看"}
      </button>
    </div>;
  }

  function renderActions(project: DirectoryProject) {
    if (project.locked) return renderRequestAction(project);
    const canManage = canManageProject(project);
    const management = canManage ? {
      update: () => open(project, "update"),
      publish: () => open(project, "public"),
      remove: () => setDeleteTarget(project),
    } : undefined;
    return <ProjectActionBar projectId={project.id} name={project.name} follows={follows}
      edit={() => open(project, canManage ? "edit" : "tags")} share={() => void openShare(project)}
      download={() => window.location.assign(downloadUrl(project))} onMessage={setMessage}
      management={management} fromDepartment />;
  }

  function open(project: PrototypeProject, next: Dialog) {
    setActive(project);
    setDialog(next);
    setError("");
    setName(project.name);
    setCollaborationDepartmentIds(project.collaborationDepartmentIds ?? []);
    setDraftTags(next === "edit" ? project.tags ?? [] : []);
    setCategoryId(project.categoryId ?? "");
    setPublicEnabled(project.isPublic);
    setShareEnabled(project.shareEnabled);
    setExpiresAt(toDatetimeLocalValue(project.shareExpiresAt));
    setPassword(null);
    setUploadSelection(null);
    setUploadProgress(null);
  }

  function closeDialog() {
    setDialog(null);
    setActive(null);
  }

  async function openShare(project: PrototypeProject) {
    const target = { ...project, shareCode: "" };
    open(target, "share");
    try {
      const response = await fetch(withBasePath(`/api/projects/${project.id}/share`), { cache: "no-store" });
      const result = await response.json() as { share?: ProjectShareSettings; message?: string };
      if (!response.ok || !result.share) throw new Error(result.message ?? "无法加载分享设置");
      if (activeRef.current !== target) return;
      setActive({ ...target, ...result.share });
      setShareEnabled(result.share.shareEnabled);
      setExpiresAt(toDatetimeLocalValue(result.share.shareExpiresAt));
    } catch (cause) {
      if (activeRef.current === target) setError(cause instanceof Error ? cause.message : "无法加载分享设置");
    }
  }

  async function saveChanges(changes: Record<string, unknown>, appendTags = false) {
    const target = activeRef.current;
    if (!target) return false;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(withBasePath(`/api/projects/${target.id}${appendTags ? "/tags" : ""}`), {
        method: appendTags ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      const result = await response.json() as {
        project?: PrototypeProject;
        share?: ProjectShareSettings;
        tags?: string[];
        message?: string;
      };
      if (!response.ok) throw new Error(result.message ?? "保存失败");
      setProjects((items) => items.map((item) => {
        if (item.id !== target.id) return item;
        if (result.project) return result.project;
        if (result.share) {
          const { shareEnabled, shareExpiresAt, shareHasPassword } = result.share;
          return { ...item, shareEnabled, shareExpiresAt, shareHasPassword };
        }
        return { ...item, tags: result.tags ?? item.tags };
      }));
      closeDialog();
      setMessage(appendTags ? "原型标签已添加" : "原型信息已保存");
      router.refresh();
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function saveShare() {
    if (!active) return;
    const changes = changedProjectShareSettings(active, shareEnabled, expiresAt, password);
    const saved = Object.keys(changes).length ? await saveChanges(changes) : { project: active };
    if (!saved) return;
    closeDialog();
    const savedProject = { ...active, ...(saved.project ?? saved.share) };
    if (!savedProject.shareEnabled) return setMessage(changes.shareEnabled === false ? "分享已关闭" : "分享设置已保存，分享已关闭");
    if (await copyText(formatShareDetails(savedProject, `${demoUrl}/share/${savedProject.shareCode}/`))) {
      setMessage(savedProject.sharePassword ? "分享链接和密码已自动复制" : "分享链接已自动复制");
    } else {
      setMessage("分享已保存，但浏览器未授权自动复制");
    }
  }

  async function savePublic() {
    if (!active) return;
    if (publicEnabled && !categoryId) return setError("请选择业务分类");
    const saved = await saveChanges({
      isPublic: publicEnabled,
      ...(publicEnabled ? { categoryId } : {}),
    });
    if (saved) setMessage(publicEnabled ? "已公开到广场" : "已取消公开");
  }

  async function updateFile() {
    if (!active || !uploadSelection) return;
    setLoading(true);
    try {
      const form = new FormData();
      setUploadProgress({
        phase: uploadSelection.kind === "folder" ? "packing" : "uploading",
        percent: 0,
      });
      await appendPrototypeUpload(form, uploadSelection, setUploadProgress);
      form.set("name", active.name);
      const result = await uploadPrototypeForm<{ project: PrototypeProject }>(
        withBasePath(`/api/projects/${active.id}/file`),
        form,
        setUploadProgress,
        uploadSelection.kind === "folder" ? FOLDER_PACKING_COMPLETE_PERCENT : 0,
      );
      setProjects((items) =>
        items.map((item) => (item.id === active.id ? result.project : item)),
      );
      setDialog(null);
      setMessage("原型已更新");
      router.refresh();
    } catch (cause) {
      setUploadProgress(null);
      setError(cause instanceof Error ? cause.message : "更新失败");
    } finally {
      setLoading(false);
    }
  }

  async function remove(project: PrototypeProject) {
    const response = await fetch(withBasePath(`/api/projects/${project.id}`), {
      method: "DELETE",
    });
    if (response.ok) {
      setProjects((items) => items.filter((item) => item.id !== project.id));
      setDeleteTarget(null);
      setMessage("原型已移入回收站");
      router.refresh();
    } else {
      setDeleteTarget(null);
      setError((await response.json()).message ?? "删除失败");
    }
  }

  async function retryPreview(project: PrototypeProject) {
    setProjects((items) => items.map((item) => item.id === project.id
      ? { ...item, previewStatus: "pending", previewError: null }
      : item));
    const response = await fetch(withBasePath(`/api/projects/${project.id}/preview`), { method: "POST" });
    if (!response.ok) {
      const result = await response.json();
      setProjects((items) => items.map((item) => item.id === project.id
        ? { ...item, previewStatus: "failed" }
        : item));
      setError(result.message ?? "预览图重试失败");
    } else {
      setMessage("预览图已重新加入生成队列");
    }
  }

  async function copyShare(project: PrototypeProject) {
    if (!project.shareEnabled) return;
    if (await copyText(formatShareDetails(project, `${demoUrl}/share/${project.shareCode}/`))) {
      setMessage(project.sharePassword ? "分享链接和密码已复制" : "分享链接已复制");
    } else {
      setMessage("浏览器未授权复制，请在分享弹窗中查看");
    }
  }

  async function copyCurrentShareDetails() {
    if (!active) return;
    const details = formatShareDetails({
      ...active,
      sharePassword: password ?? active.sharePassword,
      shareExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    }, `${demoUrl}/share/${active.shareCode}/`);
    if (await copyText(details)) setMessage("分享信息已复制");
    else setError("浏览器未授权复制，请手动选择分享信息");
  }

  function renderDepartments(
    parent: string | null,
    depth = 0,
  ): React.ReactNode {
    return departments
      .filter(
        (item) =>
          item.parentId === parent ||
          (parent === null &&
            item.parentId &&
            !departments.some((entry) => entry.id === item.parentId)),
      )
      .map((item) => (
        <div key={item.id}>
          <button
            className={`admin-dept-item${departmentId === item.id ? " is-active" : ""}`}
            style={{ paddingLeft: 12 + depth * 16 }}
            onClick={() => {
              setDepartmentId(item.id);
              setPage(1);
              setMobileDepartmentsOpen(false);
            }}
          >
            <span>{item.name}</span>
            <b>
              {departmentCounts.get(item.id)}
            </b>
          </button>
          {renderDepartments(item.id, depth + 1)}
        </div>
      ));
  }

  return (
    <section className="admin-projects-layout">
      <SuccessMessage message={message} onClose={() => setMessage("")} />
      <aside className={`admin-project-depts mobile-context-panel${mobileDepartmentsOpen ? " is-open" : ""}`} id="admin-project-department-panel">
        <header>部门范围</header>
        <button type="button" className={`admin-dept-item${!departmentId ? " is-active" : ""}`} onClick={() => {
          setDepartmentId("");
          setPage(1);
          setMobileDepartmentsOpen(false);
        }}><span>全部</span><b>{projects.length}</b></button>
        {renderDepartments(null)}
      </aside>
      <button className={`mobile-context-backdrop${mobileDepartmentsOpen ? " is-open" : ""}`} type="button" aria-label="关闭部门范围" tabIndex={mobileDepartmentsOpen ? 0 : -1} onClick={() => setMobileDepartmentsOpen(false)} />
      <div className="admin-project-main">
        <header className="projects-toolbar">
          <div>
            <h1>部门原型</h1>
          </div>
          <div className="projects-toolbar-actions department-project-toolbar-actions">
            <button className="ui-button mobile-context-trigger" type="button" aria-controls="admin-project-department-panel" aria-expanded={mobileDepartmentsOpen} onClick={() => setMobileDepartmentsOpen(true)}><PanelLeft size={16} />部门</button>
            <label className="search-box">
              <input
                className="ui-input"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                placeholder="搜索原型"
              />
              <Search size={15} />
            </label>
            <div className="department-project-filters">
              <label className="project-follow-filter">
                <input type="checkbox" checked={accessibleOnly}
                  onChange={(event) => { setAccessibleOnly(event.target.checked); setPage(1); }} />
                仅看有权限的
              </label>
              <label className="project-follow-filter">
                <input type="checkbox" checked={followedOnly} disabled={!followedIds}
                  onChange={(event) => { setFollowedOnly(event.target.checked); setPage(1); }} />
                我关注的
              </label>
              {tags.length ? (
                <ProjectTagFilter options={tags} selected={activeTags} onChange={(next) => { setSelectedTags(next); setPage(1); }} />
              ) : null}
            </div>
            <span className="view-segment">
              <button
                className={view === "card" ? "is-active" : ""}
                title="卡片视图"
                onClick={() => { setView("card"); setPage(1); }}
              >
                <Grid2X2 size={16} />
              </button>
              <button
                className={view === "list" ? "is-active" : ""}
                title="列表视图"
                onClick={() => { setView("list"); setPage(1); }}
              >
                <List size={16} />
              </button>
            </span>
          </div>
        </header>
        {error && !dialog ? <div className="inline-error">{error}</div> : null}
        <ProjectFollowFeedback state={follows} />
        <div className="projects-results">
        {visible.length === 0 ? (
          <div className="empty-state"><FileCode2 size={42} /><b>{followedOnly ? "没有符合条件的关注原型" : "暂无部门原型"}</b>{!followedOnly && <p>当前部门范围内没有符合条件的原型</p>}</div>
        ) : view === "card" ? (
          <div className="prototype-grid">
            {pagedProjects.map((project, index) => (
              <article className="prototype-card" key={project.id}>
                <div className="prototype-preview-shell">
                  {projectLink(project, "prototype-preview", <>
                    {project.previewUrl ? (
                      <Image src={project.previewUrl} alt="" fill sizes="360px" loading={index < 12 ? "eager" : "lazy"} unoptimized />
                    ) : (
                      <span className={`preview-loading${project.previewStatus === "failed" ? " is-failed" : ""}`}>
                        <LoaderCircle size={28} aria-hidden="true" />
                        {project.previewStatus === "failed" ? "预览图生成失败" : "预览图生成中"}
                      </span>
                    )}
                    <i><Eye size={14} />{project.visitCount}</i>
                  </>, `${project.locked ? "查看申请信息" : "打开原型"} ${project.name}`)}
                  {!project.locked && project.previewStatus === "failed" && canManageProject(project) && <ProjectPreviewRetry retry={() => void retryPreview(project)} />}
                </div>
                <div className="prototype-card-body">
                  <div className="prototype-title-row">
                    {projectLink(project, "prototype-name", project.name)}
                    <span className="prototype-title-tags">
                      {project.locked ? <span className="status-tag">{project.requestStatus === "rejected" ? "已拒绝" : project.requestStatus === "revoked" ? "已撤销" : "未授权"}</span>
                        : <span className={`status-tag${project.shareEnabled ? " status-tag-primary" : ""}`}>{project.shareEnabled ? "已共享" : "未共享"}</span>}
                      <span className={`status-tag${project.isPublic ? " status-tag-success" : ""}`}>{project.isPublic ? "已公开" : "未公开"}</span>
                    </span>
                  </div>
                  <ProjectTagList tags={project.tags} />
                  <div className="prototype-meta">
                    <span>
                      {project.ownerName} · {project.departmentName}
                    </span>
                    <span>{formatDate(project.updatedAt)} 更新</span>
                  </div>
                </div>
                {renderActions(project)}
              </article>
            ))}
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table admin-project-table responsive-table">
              <thead>
                <tr>
                  <th className="serial-column">序号</th>
                  <th>原型</th>
                  <th>负责人</th>
                  <th>部门</th>
                  <th>公开</th>
                  <th>分享</th>
                  <th>访问量</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {pagedProjects.map((project, index) => (
                  <tr key={project.id}>
                    <td>{(safePage - 1) * pageSize + index + 1}</td>
                    <td>
                      {projectLink(project, "table-link directory-table-link", <>
                        {project.previewUrl && <Image src={project.previewUrl} width={52} height={32} alt="" unoptimized />}
                        <span>{project.name}</span>
                      </>)}
                      <ProjectTagList tags={project.tags} />
                      {project.previewStatus === "failed" && (
                        <div className="table-preview-failure">
                          <span>预览图生成失败</span>
                          {!project.locked && canManageProject(project) && <ProjectPreviewRetry retry={() => void retryPreview(project)} />}
                        </div>
                      )}
                    </td>
                    <td>{project.ownerName}</td>
                    <td>{project.departmentName}</td>
                    <td>
                      {project.isPublic ? project.categoryName : "未公开"}
                    </td>
                    <td>{project.locked ? "—" : project.shareEnabled ? (canManageProject(project) ? <span className="table-share-cell"><a className="table-share-link" href={`${demoUrl}/share/${project.shareCode}/`} target="_blank" rel="noreferrer" title={`${demoUrl}/share/${project.shareCode}/`}><Share2 size={13} /><span>{demoUrl}/share/{project.shareCode}/</span></a><button className="icon-button table-copy-share" type="button" title="复制分享链接和密码" onClick={() => void copyShare(project)}><Copy size={14} /></button></span> : "已开启") : "已关闭"}</td>
                    <td>{project.visitCount}</td>
                    <td>{formatDate(project.updatedAt)}</td>
                    <td>{renderActions(project)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        </div>
        {visible.length ? <Pagination total={visible.length} page={safePage} pageSize={pageSize} pageSizeOptions={view === "card" ? [12, 24, 48] : [20, 50, 100]} onPageChange={setPage} onPageSizeChange={(value) => { if (view === "card") setCardPageSize(value); else setListPageSize(value); setPage(1); }} /> : null}
      </div>

      <ConfirmDialog open={Boolean(deleteTarget)} title={deleteTarget ? `将“${deleteTarget.name}”移入回收站？` : "移入回收站？"} description="回收期间原型和分享链接将暂停访问。有删除权限的人可以从回收站恢复。" confirmLabel="移入回收站" onCancel={() => setDeleteTarget(null)} onConfirm={() => { if (deleteTarget) void remove(deleteTarget); }} />

      {requestTarget?.locked && <RequestAccessDialog project={requestTarget} applicant={applicant}
        onClose={() => setRequestTargetId(null)} onSubmit={(request) => {
          setProjects((items) => items.map((item) => item.id === request.projectId && item.locked
            ? { ...item, requestStatus: "pending" as const, requestId: request.id } : item));
          setRequestTargetId(null);
          setMessage("申请已提交，请等待审批");
          router.refresh();
        }} />}

      {dialog && active ? (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-project-dialog-title"
          >
            <header className="modal-header">
              <h2 className="modal-title" id="admin-project-dialog-title">
                {dialog === "tags" ? "编辑标签" : dialog === "edit"
                  ? "编辑原型"
                  : dialog === "update"
                    ? "更新原型"
                    : dialog === "public"
                      ? "公开设置"
                      : "分享设置"}
              </h2>
              <button className="icon-button" type="button" aria-label="关闭" disabled={loading} onClick={closeDialog}>
                <X size={18} />
              </button>
            </header>
            <div className="modal-body">
              <div className="dialog-form">
                {dialog === "tags" ? (
                  <ProjectTagEditor options={tags} existing={active.tags} selected={draftTags} onChange={setDraftTags} disabled={loading} />
                ) : dialog === "edit" ? (
                  <>
                    <label className="form-field">
                      <span className="form-label">名称</span>
                      <input
                        className="ui-input"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                      />
                    </label>
                    <ProjectCollaborationSelect
                      departments={departments}
                      primaryId={active.departmentId}
                      selected={collaborationDepartmentIds}
                      onChange={setCollaborationDepartmentIds}
                      editableIds={canManageAllDepartments || active.ownerId === actorId ? undefined : allowedDepartmentIds}
                    />
                    <ProjectTagEditor options={tags} selected={draftTags} onChange={setDraftTags} disabled={loading} />
                  </>
                ) : dialog === "update" ? (
                  <>
                    <PrototypeUploadPicker disabled={loading} selection={uploadSelection} onError={setError} onChange={setUploadSelection} />
                    {uploadProgress ? <PrototypeUploadProgressBar progress={uploadProgress} /> : null}
                    <div className="replace-note">
                      <RefreshCw size={16} />
                      新文件将成为当前版本。旧版本可在版本历史中预览，并继续占用存储空间。
                    </div>
                  </>
                ) : dialog === "public" ? (
                  <>
                    <div className="share-switch-row">
                      <div>
                        <b>公开到广场</b>
                        <p>开启后，所有已登录人员均可在公开广场访问。</p>
                      </div>
                      <button
                        className={`toggle-switch${publicEnabled ? " is-on" : ""}`}
                        type="button"
                        role="switch"
                        aria-label="公开到广场"
                        aria-checked={publicEnabled}
                        onClick={() => setPublicEnabled((value) => !value)}
                      />
                    </div>
                    {publicEnabled ? (
                      <label className="form-field">
                        <span className="form-label form-label-required">业务分类</span>
                        <PlatformSelect
                          value={categoryId}
                          onChange={setCategoryId}
                          placeholder="请选择分类"
                          options={categories
                            .filter((item) => item.enabled)
                            .map((item) => ({ value: item.id, label: item.name }))}
                        />
                      </label>
                    ) : null}
                  </>
                ) : !active.shareCode ? (
                  !error && <span role="status">正在加载分享设置…</span>
                ) : (
                  <>
                    <div className="share-switch-row">
                      <div>
                        <b>开启分享链接</b>
                        <p>开启后，获得分享链接的人员可访问原型。</p>
                      </div>
                      <button
                        className={`toggle-switch${shareEnabled ? " is-on" : ""}`}
                        type="button"
                        role="switch"
                        aria-label="开启分享"
                        aria-checked={shareEnabled}
                        onClick={() => setShareEnabled((value) => !value)}
                      />
                    </div>
                    {shareEnabled ? <>
                    <label className="form-field">
                      <span className="form-label">截止时间</span>
                      <input
                        className="ui-input"
                        type="datetime-local"
                        value={expiresAt}
                        onChange={(event) => setExpiresAt(event.target.value)}
                      />
                    </label>
                    <label className="form-field">
                      <span className="form-label">访问密码</span>
                      <input
                        className="ui-input"
                        value={password ?? active.sharePassword ?? ""}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={active.shareHasPassword && !active.sharePassword && password === null
                          ? "已设置密码，留空保留"
                          : "留空表示无需密码"}
                      />
                    </label>
                    {active.shareHasPassword && !active.sharePassword && password === null && (
                      <button className="ui-button" type="button" onClick={() => setPassword("")}>移除现有密码</button>
                    )}
                    <div className="form-field">
                      <span className="share-details-heading"><span className="form-label">分享信息</span><button className="icon-button" type="button" title="复制分享信息" aria-label="复制分享信息" onClick={() => void copyCurrentShareDetails()}><Copy size={15} /></button></span>
                      <pre className="share-details-preview">{formatShareDetails({ ...active, sharePassword: password ?? active.sharePassword, shareExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : null }, `${demoUrl}/share/${active.shareCode}/`)}</pre>
                    </div>
                    </> : null}
                  </>
                )}
                {error ? <div className="field-error">{error}</div> : null}
              </div>
            </div>
            <footer className="modal-footer">
              <button className="ui-button" disabled={loading} onClick={closeDialog}>
                取消
              </button>
              <button
                className="ui-button ui-button-primary"
                disabled={loading || (dialog === "update" && !uploadSelection)
                  || (dialog === "tags" && !draftTags.length) || (dialog === "share" && !active.shareCode)}
                onClick={() =>
                  dialog === "tags" ? void saveChanges({ tags: draftTags }, true)
                    : dialog === "edit"
                    ? void saveChanges({ name, collaborationDepartmentIds, tags: draftTags, previousTags: active.tags ?? [] })
                    : dialog === "update"
                      ? void updateFile()
                      : dialog === "public"
                        ? void savePublic()
                        : void saveShare()
                }
              >
                {loading ? "处理中..." : "确认"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </section>
  );
}
