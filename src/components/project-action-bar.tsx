"use client";

import { Download, Edit3, Eye, RefreshCw, Share2, Trash2 } from "lucide-react";
import { CopyProjectIdButton } from "@/components/copy-project-id-button";
import { AccessManager } from "@/components/project-access";
import { ProjectDocumentsLink } from "@/components/project-documents-link";
import { ProjectFollowButton, type useProjectFollows } from "@/components/project-follow";
import { ProjectResponsiblesManager } from "@/components/project-responsibles-manager";
import { ProjectVersionHistoryLink } from "@/components/project-version-history-link";

type ManagementActions = {
  update: () => void;
  publish: () => void;
  remove: () => void;
};

export function ProjectActionBar({ projectId, name, ownerId, ownerName, follows, edit, share, download, onMessage, management, fromDepartment = false }: {
  projectId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  follows: ReturnType<typeof useProjectFollows>;
  edit: () => void;
  share: () => void;
  download: () => void;
  onMessage: (text: string) => void;
  management?: ManagementActions;
  fromDepartment?: boolean;
}) {
  return (
    <div className="project-action-bar" role="group" aria-label="原型操作">
      <div className="project-action-row">
        <button type="button" title="编辑" aria-label="编辑" onClick={edit}>
          <Edit3 aria-hidden="true" /><span className="action-label">编辑</span>
        </button>
        {management && (
          <button type="button" title="更新" aria-label="更新" onClick={management.update}>
            <RefreshCw aria-hidden="true" /><span className="action-label">更新</span>
          </button>
        )}
        <ProjectDocumentsLink projectId={projectId} fromDepartment={fromDepartment} />
        <ProjectVersionHistoryLink projectId={projectId} workspace={fromDepartment ? "/admin/projects" : "/projects"} />
        {management && <ProjectResponsiblesManager projectId={projectId} name={name} ownerId={ownerId} ownerName={ownerName} onMessage={onMessage} />}
        <ProjectFollowButton projectId={projectId} state={follows} />
      </div>
      <div className="project-action-row project-action-row-secondary">
        {management && <button type="button" title="公开" aria-label="公开" onClick={management.publish}>
          <Eye aria-hidden="true" /><span className="action-label">公开</span>
        </button>}
        <button type="button" title="分享" aria-label="分享" onClick={share}>
          <Share2 aria-hidden="true" /><span className="action-label">分享</span>
        </button>
        <button type="button" title="下载原型" aria-label="下载原型" onClick={download}>
          <Download aria-hidden="true" /><span className="action-label">下载</span>
        </button>
        <CopyProjectIdButton projectId={projectId} onMessage={onMessage} />
        {management && <AccessManager projectId={projectId} name={name} />}
        {management && <button className="danger" type="button" title="删除" aria-label={`删除原型 ${name}`} onClick={management.remove}>
          <Trash2 aria-hidden="true" /><span className="action-label">删除</span>
        </button>}
      </div>
    </div>
  );
}

export function ProjectPreviewRetry({ retry }: { retry: () => void }) {
  return <button className="project-preview-retry" type="button" aria-label="重新生成预览图" onClick={retry}>
    <RefreshCw size={13} aria-hidden="true" />重试
  </button>;
}
