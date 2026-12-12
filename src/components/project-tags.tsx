"use client";

import { Tag, X } from "lucide-react";
import { useState } from "react";
import { ProjectMultiSelect } from "@/components/project-multi-select";
import { isProjectTag, maxProjectTagLength, maxProjectTags, projectTagKey } from "@/lib/project-tags";

type TagSelection = {
  options: string[];
  selected: string[];
  onChange: (tags: string[]) => void;
};

export function ProjectTagFilter({ options, selected, onChange }: TagSelection) {
  return <ProjectMultiSelect inline label="原型标签" options={options.map((tag) => ({ id: tag, label: tag }))}
    selected={selected} onChange={onChange} />;
}

export function ProjectTagList({ tags }: { tags: string[] | undefined }) {
  if (!tags?.length) return null;
  return <ul className="project-tag-list" aria-label="原型标签">
    {tags.map((tag) => <li key={tag}>{tag}</li>)}
  </ul>;
}

export function ProjectTagEditor({ options, selected, onChange, disabled, existing = [] }: TagSelection & {
  disabled: boolean;
  existing?: string[];
}) {
  const [query, setQuery] = useState("");
  const tag = projectTagKey(query);
  const assigned = new Set([...existing, ...selected]);
  const matches = options.filter((option) => !assigned.has(option) && option.includes(tag));
  const canAdd = isProjectTag(tag) && !assigned.has(tag);
  const isNew = canAdd && !options.includes(tag);
  const full = assigned.size >= maxProjectTags;

  function add(value: string) {
    onChange([...selected, value]);
    setQuery("");
  }

  return (
    <fieldset className="project-tag-editor" disabled={disabled}>
      <legend className="form-label">原型标签</legend>
      <ProjectTagList tags={existing} />
      {selected.length > 0 && <div className="project-tag-list">
        {selected.map((value) => <button className="project-tag-chip" key={value} type="button" aria-label={`移除标签 ${value}`}
          onClick={() => onChange(selected.filter((item) => item !== value))}>{value}<X size={12} aria-hidden="true" /></button>)}
      </div>}
      <input type="search" className="ui-input" value={query} maxLength={maxProjectTagLength * 2} disabled={full}
        aria-label="搜索或添加标签" placeholder="搜索或添加标签" onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || !canAdd) return;
          event.preventDefault();
          add(tag);
        }} />
      {!full && <div className="project-tag-options">
        {matches.map((value) => <button className="ui-button ui-button-sm" key={value} type="button" onClick={() => add(value)}>
          <Tag size={12} aria-hidden="true" />{value}
        </button>)}
        {isNew && <button className="ui-button ui-button-sm" type="button" onClick={() => add(tag)}>添加「{tag}」</button>}
      </div>}
      {tag && !isProjectTag(tag) && <span className="field-error">标签须为 1 至 {maxProjectTagLength} 个字符。</span>}
      {full && <span className="field-help">已达到 {maxProjectTags} 个标签上限。</span>}
    </fieldset>
  );
}
