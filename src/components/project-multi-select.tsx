"use client";

import { ChevronDown, Tag, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Department } from "@/lib/types";
import styles from "./project-multi-select.module.css";

interface SelectionOption {
  id: string;
  label: string;
  disabled?: boolean;
}

export function ProjectMultiSelect({ label, options, selected, onChange, inline = false }: {
  label: string;
  options: SelectionOption[];
  selected: string[];
  onChange: (value: string[]) => void;
  inline?: boolean;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const [search, setSearch] = useState("");
  const count = options.filter((option) => !option.disabled && selected.includes(option.id)).length;
  const visibleOptions = options.filter((option) => option.label.toLowerCase().includes(search.trim().toLowerCase()));
  const triggerLabel = `${inline ? label : "选择部门"}${count ? ` · ${count}` : ""}`;

  return (
    <div className={inline ? styles.inline : styles.field}>
      {inline ? null : <span className="form-label">{label}</span>}
      <details
        className={styles.select}
        ref={details}
        onBlur={(event) => {
          if (inline && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && details.current?.open) {
            event.stopPropagation();
            details.current.open = false;
            details.current.querySelector("summary")?.focus();
          }
        }}
      >
        <summary className={`ui-button ${styles.trigger}`} title={inline ? triggerLabel : undefined} aria-label={inline ? triggerLabel : undefined} data-active={inline && count > 0 ? true : undefined}>
          {inline && <Tag className={styles.compactIcon} size={16} aria-hidden="true" />}
          <span>{triggerLabel}</span>
          <ChevronDown className={styles.chevron} size={14} aria-hidden="true" />
        </summary>
        <div className={styles.panel}>
          <input className="ui-input" value={search} aria-label={`搜索${label}`} placeholder={`搜索${label}`} onChange={(event) => setSearch(event.target.value)} />
          <div className={styles.options}>
            {visibleOptions.map((option) => (
              <label key={option.id} className={styles.option}>
                <input
                  type="checkbox"
                  checked={selected.includes(option.id)}
                  disabled={option.disabled}
                  onChange={(event) => onChange(event.target.checked ? [...selected, option.id] : selected.filter((id) => id !== option.id))}
                />
                <span>{option.label}</span>
              </label>
            ))}
            {visibleOptions.length === 0 ? <span className={styles.empty}>没有符合条件的选项</span> : null}
          </div>
          {inline && count > 0 ? <button className="ui-button" type="button" onClick={() => onChange([])}>清除标签</button> : null}
        </div>
      </details>
      {inline ? null : (
        <div className={styles.chips}>
          {options.filter((option) => selected.includes(option.id)).map((option) => (
            <span className={styles.chip} key={option.id}>
              {option.label}
              {option.disabled ? null : <button type="button" aria-label={`移除${option.label}`} onClick={() => onChange(selected.filter((id) => id !== option.id))}><X size={13} /></button>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProjectCollaborationSelect({ departments, primaryId, selected, onChange, editableIds }: {
  departments: Department[];
  primaryId: string;
  selected: string[];
  onChange: (value: string[]) => void;
  editableIds?: ReadonlySet<string>;
}) {
  const options = departments
    .filter((department) => department.id === primaryId || !editableIds || editableIds.has(department.id) || selected.includes(department.id))
    .map((department) => ({
      id: department.id,
      label: department.id === primaryId ? `${department.name}（所属部门）` : department.name,
      disabled: department.id === primaryId || (editableIds !== undefined && !editableIds.has(department.id)),
    }));
  return (
    <ProjectMultiSelect
      label="协作部门"
      options={options}
      selected={[primaryId, ...selected]}
      onChange={(ids) => onChange(ids.filter((id) => id !== primaryId))}
    />
  );
}
