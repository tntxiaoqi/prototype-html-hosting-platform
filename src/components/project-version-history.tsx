"use client";

import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PagePanel } from "@/components/page-panel";
import { withBasePath } from "@/lib/app-path";
import { aiProviders } from "@/lib/ai-assistant-providers";
import type { ProjectVersionHistory, ProjectVersionSummary, VersionAnalysisStatus } from "@/lib/version-history-types";
import styles from "./project-version-history.module.css";

const dateFormatter = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
const statuses: Record<VersionAnalysisStatus, string> = {
  initial: "初始版本",
  disabled: "未启用分析",
  unconfigured: "分析服务不可用",
  queued: "分析排队中",
  running: "分析进行中",
  completed: "分析完成",
  failed: "分析失败",
};

async function requestHistory(url: string, init?: RequestInit): Promise<ProjectVersionHistory> {
  const response = await fetch(url, { cache: "no-store", ...init });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || "暂时无法获取版本历史，请重试。");
  }
  return response.json();
}

export function ProjectVersionHistoryPage({ projectId, workspace, initialVersion }: {
  projectId: string;
  workspace: "/projects" | "/admin/projects";
  initialVersion?: string;
}) {
  const endpoint = withBasePath(`/api/projects/${encodeURIComponent(projectId)}/versions`);
  const [history, setHistory] = useState<ProjectVersionHistory | null>(null);
  const [selectedVersion, setSelectedVersion] = useState(initialVersion);
  const [order, setOrder] = useState("newest");
  const [initialAttempt, setInitialAttempt] = useState(0);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = history?.versions[0];
  const selected = history?.versions.find((item) => String(item.version) === selectedVersion) ?? current;
  const pending = history?.versions.some(({ status }) => status === "queued" || status === "running") ?? false;

  useEffect(() => {
    const controller = new AbortController();
    requestHistory(endpoint, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setHistory(data);
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, [endpoint, initialAttempt]);

  useEffect(() => {
    if (!pending || busy) return;
    const controller = new AbortController();
    let timer = window.setTimeout(refresh, 2000);

    async function refresh() {
      try {
        const data = await requestHistory(endpoint, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setHistory(data);
        setPollError(false);
      } catch {
        if (!controller.signal.aborted) setPollError(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 2000);
    }

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [endpoint, pending, busy]);

  async function mutate(url: string, init: RequestInit) {
    setError("");
    setBusy(true);
    try {
      setHistory(await requestHistory(url, init));
      setPollError(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const versions = history?.versions ?? [];
  const sortedVersions = order === "oldest" ? [...versions].reverse() : versions;
  const retryVersion = history?.canManage && history.analysisEnabled && history.analysisAvailable &&
    (selected?.status === "failed" || selected?.status === "unconfigured" || selected?.status === "completed") ? selected.version : null;

  return (
    <PagePanel title="版本历史" actions={
      <Link className="ui-button" href={workspace}>
        <ArrowLeft size={16} aria-hidden="true" />{workspace === "/projects" ? "返回我的原型" : "返回部门原型"}
      </Link>
    }>
      <div className={styles.content}>
        {error ? <div className="inline-error" role="alert">{error}</div> : null}
        {!history ? error ? (
          <button type="button" className={`ui-button ${styles.retryLoad}`} onClick={() => {
            setError("");
            setInitialAttempt((value) => value + 1);
          }}>重新加载</button>
        ) : <p role="status">正在加载版本历史…</p> : (
          <>
            <h2 className={styles.projectName}>{history.projectName}</h2>
            {history.canManage ? (
              <div className={`share-switch-row ${styles.settings}`}>
                <div>
                  <b id="version-analysis-label">启用 AI 变更分析</b>
                  <p id="version-analysis-description">启用后，后续更新会把提取的界面、文案、弹窗、交互、布局及说明证据发送给 {history.analysisProvider ? aiProviders[history.analysisProvider].label : "当前 AI 服务"} 生成报告。</p>
                  {!history.analysisAvailable ? <p>分析服务尚未配置，请联系管理员。</p> : null}
                </div>
                <button
                  type="button"
                  role="switch"
                  className={`toggle-switch${history.analysisEnabled ? " is-on" : ""}`}
                  aria-labelledby="version-analysis-label"
                  aria-describedby="version-analysis-description"
                  aria-checked={history.analysisEnabled}
                  disabled={busy || (!history.analysisAvailable && !history.analysisEnabled)}
                  onClick={() => void mutate(endpoint, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ analysisEnabled: !history.analysisEnabled, provider: history.analysisProvider ?? undefined }),
                  })}
                />
              </div>
            ) : null}
            {selected ? (
              <div className={styles.workspace}>
                <section className={styles.panel} aria-labelledby="version-list-heading">
                  <header className={styles.panelHeader}>
                    <h3 id="version-list-heading">版本列表</h3>
                    <select className={`ui-input ${styles.sort}`} aria-label="版本排序" value={order} onChange={(event) => setOrder(event.target.value)}>
                      <option value="newest">最新优先</option>
                      <option value="oldest">最早优先</option>
                    </select>
                  </header>
                  <ol className={styles.versions} role="list">
                    {sortedVersions.map((item) => <li key={item.version} className={styles.version}>
                      <button
                        type="button"
                        className={styles.selectVersion}
                        aria-label={`查看 V${item.version} 报告`}
                        aria-describedby={`version-${item.version}-details version-${item.version}-status`}
                        aria-pressed={selected.version === item.version}
                        aria-controls="version-report"
                        onClick={() => setSelectedVersion(String(item.version))}
                      >
                        <span className={styles.versionName}>
                          <strong>V{item.version}</strong>
                          {current?.version === item.version ? <span className="status-tag status-tag-primary">当前版本</span> : null}
                        </span>
                        <span id={`version-${item.version}-details`} className={styles.versionDetails}><time dateTime={item.uploadedAt}>{dateFormatter.format(new Date(item.uploadedAt))}</time> · {item.uploadedBy}</span>
                        <span id={`version-${item.version}-status`} className={styles.versionDetails}>{statuses[item.status]}</span>
                      </button>
                      <a className={`ui-button ui-button-sm ${styles.preview}`} href={item.reviewUrl ?? item.viewerUrl} target="_blank" rel="noreferrer" title={`预览 V${item.version}（在新标签页打开）`} aria-label={`预览 V${item.version}`}>
                        <ExternalLink size={14} aria-hidden="true" />预览
                      </a>
                    </li>)}
                  </ol>
                </section>
                <section id="version-report" className={styles.panel} aria-labelledby="version-report-heading">
                  <header className={styles.panelHeader}>
                    <h3 id="version-report-heading">V{selected.version} 变更报告</h3>
                    {retryVersion !== null ? <button type="button" className="ui-button" disabled={busy} onClick={() => void mutate(`${endpoint}/${retryVersion}/retry`, { method: "POST" })}>
                      <RefreshCw size={14} aria-hidden="true" />重新分析
                    </button> : null}
                  </header>
                  <VersionReportContent version={selected} pollError={pending && pollError} />
                </section>
              </div>
            ) : <p>暂无版本记录</p>}
          </>
        )}
      </div>
    </PagePanel>
  );
}

function VersionReportContent({ version, pollError }: { version: ProjectVersionSummary; pollError: boolean }) {
  const { status, error, report } = version;
  return (
    <div className={styles.report}>
      {version.version > 1 ? <p className={styles.comparison}>V{version.version - 1} → V{version.version}</p> : null}
      <p role="status" className={styles.reportStatus}>{statuses[status]}</p>
      {status === "initial" ? <p>首个上传版本没有可供比较的上一版本。</p> : null}
      {status === "failed" && error ? <p className="inline-error">{error}</p> : null}
      {pollError ? <p>暂时无法更新分析进度，稍后将自动重试。</p> : null}
      {report && report.rows.length === 0 ? <p className={report.needsVerification ? styles.verification : undefined}>
        {report.needsVerification ? "证据有限，需人工核对。" : "未发现可报告的变更。"}
      </p> : null}
      {report && report.rows.length > 0 && report.needsVerification ? <p className={styles.verification}>报告含有待人工核对的内容，请结合原型验证。</p> : null}
      {report && report.rows.length > 0 ? (
        <div className={styles.reportTableWrap} role="region" aria-label="变更明细，可横向滚动" tabIndex={0}>
          <table className={styles.reportTable} aria-label="变更明细">
            <thead><tr>
              <th scope="col">页面或模块</th><th scope="col">变化类型</th><th scope="col">上一版</th><th scope="col">新版</th><th scope="col">开发验证点</th><th scope="col">证据文件</th>
            </tr></thead>
            <tbody>{report.rows.map((row, index) => <tr key={index}>
              <th scope="row">{row.page}</th><td>{row.changeType}</td><td>{row.before}</td><td>{row.after}</td><td>{row.verification}</td>
              <td>{row.evidence.length ? <ul>{row.evidence.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul> : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
