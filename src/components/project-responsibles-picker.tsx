"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Check, ChevronRight, Search } from "lucide-react";
import { AccessDialog } from "@/components/project-access";
import type { Department } from "@/lib/types";
import type { ProjectResponsible } from "@/lib/project-lock-types";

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

export function ProjectResponsiblesPicker({
  candidates,
  departments,
  selectedIds,
  onClose,
  onComplete,
}: {
  candidates: ProjectResponsible[];
  departments: Department[];
  selectedIds: string[];
  onClose: () => void;
  onComplete: (userIds: string[]) => void;
}) {
  const [draftIds, setDraftIds] = useState(selectedIds);
  const [activeDepartmentId, setActiveDepartmentId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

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

  function toggleCandidate(id: string, checked: boolean) {
    setDraftIds((current) => {
      if (checked) return current.includes(id) ? current : [...current, id];
      return current.filter((item) => item !== id);
    });
  }

  function renderDepartments(parentId: string | null, depth = 0): ReactNode {
    return departmentChildren(departments, parentId).map((department) => {
      const hasChildren = departments.some((item) => item.parentId === department.id);
      const count = candidates.filter((candidate) =>
        descendants(departments, department.id).has(candidate.departmentId),
      ).length;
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
            <small>{count}</small>
          </button>
          {hasChildren ? renderDepartments(department.id, depth + 1) : null}
        </div>
      );
    });
  }

  return (
    <AccessDialog title="添加项目负责人" onClose={onClose} className="responsibles-picker-dialog">
      <div className="modal-body responsibles-picker-dialog-body">
        <div className="responsibles-picker-summary">
          <div>
            <strong>选择负责人</strong>
            <span>从平台在职员工中选择需要参与开发确认的人员</span>
          </div>
          <b>{draftIds.length} 人已选</b>
        </div>
        <section className="responsibles-picker" aria-label="添加负责人">
          <aside className="responsibles-departments">
            <button
              type="button"
              className={`responsibles-department${activeDepartmentId === null ? " is-active" : ""}`}
              onClick={() => setActiveDepartmentId(null)}
            >
              <span>全部部门</span>
              <small>{candidates.length}</small>
            </button>
            {renderDepartments(null)}
          </aside>
          <div className="responsibles-people">
            <div className="responsibles-people-header">
              <label className="responsibles-search">
                <Search size={15} aria-hidden="true" />
                <input
                  className="ui-input"
                  aria-label="搜索员工"
                  placeholder="搜索姓名、账号或部门"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <span className="responsibles-result-count">显示 {visibleCandidates.length} 人</span>
            </div>
            <div className="responsibles-people-list" role="group" aria-label="员工列表">
              {visibleCandidates.length ? visibleCandidates.map((candidate) => {
                const checked = draftIds.includes(candidate.id);
                return (
                  <label className={`responsibles-option${checked ? " is-selected" : ""}`} key={candidate.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => toggleCandidate(candidate.id, event.target.checked)}
                    />
                    <span>
                      <b>{candidate.name}</b>
                      <small>{candidate.account} · {candidate.departmentName}</small>
                    </span>
                    {checked ? <Check size={15} aria-hidden="true" /> : null}
                  </label>
                );
              }) : <p className="responsibles-empty">没有匹配的员工</p>}
            </div>
          </div>
        </section>
      </div>
      <footer className="modal-footer">
        <span className="responsibles-picker-footer-count">已选择 {draftIds.length} 人</span>
        <button type="button" className="ui-button" onClick={onClose}>取消</button>
        <button type="button" className="ui-button ui-button-primary" onClick={() => {
          onComplete(draftIds);
          onClose();
        }}>完成添加</button>
      </footer>
    </AccessDialog>
  );
}
