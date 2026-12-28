"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, Plus, UsersRound, X } from "lucide-react";
import { AccessDialog } from "@/components/project-access";
import { withBasePath } from "@/lib/app-path";
import type { Department } from "@/lib/types";
import type { ProjectLockState, ProjectResponsible } from "@/lib/project-lock-types";

type ResponsiblesResponse = {
  state?: ProjectLockState;
  candidates?: ProjectResponsible[];
  departments?: Department[];
  message?: string;
};

async function requestResponsibles(projectId: string, init?: RequestInit) {
  const response = await fetch(withBasePath(`/api/projects/${encodeURIComponent(projectId)}/responsibles`), {
    cache: "no-store",
    ...init,
  });
  const data = await response.json() as ResponsiblesResponse;
  if (!response.ok) throw new Error(data.message ?? "负责人设置失败");
  return data;
}

function descendants(departments: Department[], rootId: string) {
  const result = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    departments.forEach((department) => {
      if (department.parentId && result.has(department.parentId) && !result.has(department.id)) {
        result.add(department.id);
        changed = true;
      }
    });
  }
  return result;
}

function departmentChildren(departments: Department[], parentId: string | null) {
  return departments.filter((department) =>
    department.parentId === parentId
    || (parentId === null && department.parentId && !departments.some((item) => item.id === department.parentId)),
  );
}

function ResponsibleDialog({ projectId, name, ownerId, ownerName, onClose, onSaved }: {
  projectId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [candidates, setCandidates] = useState<ProjectResponsible[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeDepartmentId, setActiveDepartmentId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    requestResponsibles(projectId)
      .then((data) => {
        if (!active) return;
        const nextCandidates = data.candidates ?? [];
        const currentIds = (data.state?.responsibles ?? []).map((item) => item.id);
        setCandidates(nextCandidates);
        setDepartments(data.departments ?? []);
        setSelectedIds(currentIds.length ? currentIds : [ownerId]);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "负责人设置失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ownerId, projectId]);

  const visibleDepartmentIds = useMemo(
    () => activeDepartmentId ? descendants(departments, activeDepartmentId) : null,
    [activeDepartmentId, departments],
  );

  const visibleCandidates = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase();
    return candidates.filter((candidate) => {
      const matchesDepartment = !visibleDepartmentIds || visibleDepartmentIds.has(candidate.departmentId);
      const matchesSearch = !keyword
        || `${candidate.name} ${candidate.account} ${candidate.departmentName}`.toLocaleLowerCase().includes(keyword);
      return matchesDepartment && matchesSearch;
    });
  }, [candidates, search, visibleDepartmentIds]);

  const selectedCandidates = selectedIds.map((id) =>
    candidates.find((candidate) => candidate.id === id)
    ?? (id === ownerId ? { id, name: ownerName, account: "", departmentId: "", departmentName: "上传人" } : null),
  ).filter((candidate): candidate is ProjectResponsible => Boolean(candidate));

  function renderDepartments(parentId: string | null, depth = 0): React.ReactNode {
    return departmentChildren(departments, parentId).map((department) => {
      const hasChildren = departments.some((item) => item.parentId === department.id);
      return (
        <div key={department.id}>
          <button
            type="button"
            className={`responsibles-department${activeDepartmentId === department.id ? " is-active" : ""}`}
            style={{ paddingLeft: `${10 + depth * 16}px` }}
            onClick={() => setActiveDepartmentId(department.id)}
          >
            {hasChildren ? <ChevronRight size={14} aria-hidden="true" /> : <span className="responsibles-department-spacer" />}
            <span>{department.name}</span>
            <small>{candidates.filter((candidate) => descendants(departments, department.id).has(candidate.departmentId)).length}</small>
          </button>
          {hasChildren ? renderDepartments(department.id, depth + 1) : null}
        </div>
      );
    });
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await requestResponsibles(projectId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: selectedIds }),
      });
      onSaved(selectedIds.length ? "项目负责人已保存" : "已清空项目负责人");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "负责人设置失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessDialog title="设置项目负责人" onClose={onClose} busy={busy}>
      <div className="modal-body dialog-form responsibles-dialog-body">
        <strong>{name}</strong>
        <p className="responsibles-hint">负责人会收到锁定版本确认通知，并参与开发版本切换确认。</p>
        {loading ? <p>加载部门和员工列表…</p> : (
          <>
            <section className="responsibles-current" aria-labelledby="responsibles-current-title">
              <div className="responsibles-section-heading">
                <b id="responsibles-current-title">当前负责人</b>
                <button type="button" className="ui-button ui-button-sm" onClick={() => setPickerOpen((value) => !value)}>
                  <Plus size={14} aria-hidden="true" />添加负责人
                </button>
              </div>
              {selectedCandidates.length ? (
                <div className="responsibles-selected">
                  {selectedCandidates.map((candidate) => (
                    <span className="responsibles-chip" key={candidate.id}>
                      <span>{candidate.name}<small>{candidate.account || candidate.departmentName}</small></span>
                      <button
                        type="button"
                        aria-label={`移除负责人 ${candidate.name}`}
                        onClick={() => setSelectedIds((current) => current.filter((id) => id !== candidate.id))}
                      ><X size={13} aria-hidden="true" /></button>
                    </span>
                  ))}
                </div>
              ) : <p className="responsibles-empty">暂未选择负责人</p>}
            </section>
            {pickerOpen ? (
              <section className="responsibles-picker" aria-label="添加负责人">
                <aside className="responsibles-departments">
                  <button
                    type="button"
                    className={`responsibles-department${activeDepartmentId === null ? " is-active" : ""}`}
                    onClick={() => setActiveDepartmentId(null)}
                  >全部部门<small>{candidates.length}</small></button>
                  {renderDepartments(null)}
                </aside>
                <div className="responsibles-people">
                  <input
                    className="ui-input"
                    aria-label="搜索员工"
                    placeholder="搜索姓名或账号"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <div className="responsibles-people-list" role="group" aria-label="员工列表">
                    {visibleCandidates.length ? visibleCandidates.map((candidate) => (
                      <label className="responsibles-option" key={candidate.id}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(candidate.id)}
                          onChange={(event) => setSelectedIds((current) => event.target.checked
                            ? [...current, candidate.id]
                            : current.filter((id) => id !== candidate.id))}
                        />
                        <span>
                          <b>{candidate.name}</b>
                          <small>{candidate.account} · {candidate.departmentName}</small>
                        </span>
                        {selectedIds.includes(candidate.id) ? <Check size={15} aria-hidden="true" /> : null}
                      </label>
                    )) : <p className="responsibles-empty">没有匹配的员工</p>}
                  </div>
                  <button type="button" className="ui-button ui-button-sm" onClick={() => setPickerOpen(false)}>完成添加</button>
                </div>
              </section>
            ) : null}
          </>
        )}
        {error ? <p className="field-error" role="alert">{error}</p> : null}
      </div>
      <footer className="modal-footer">
        <button type="button" className="ui-button" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="ui-button ui-button-primary" onClick={() => void save()} disabled={busy || loading}>
          {busy ? "保存中…" : "保存负责人"}
        </button>
      </footer>
    </AccessDialog>
  );
}

export function ProjectResponsiblesManager({ projectId, name, ownerId, ownerName, onMessage }: {
  projectId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  onMessage: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" title="负责人" aria-label={`设置负责人 ${name}`} onClick={() => setOpen(true)}>
        <UsersRound aria-hidden="true" /><span className="action-label">负责人</span>
      </button>
      {open ? (
        <ResponsibleDialog
          projectId={projectId}
          name={name}
          ownerId={ownerId}
          ownerName={ownerName}
          onClose={() => setOpen(false)}
          onSaved={onMessage}
        />
      ) : null}
    </>
  );
}
