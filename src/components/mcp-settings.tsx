"use client";

import { useEffect, useState } from "react";
import { Copy, ExternalLink, Eye, EyeOff, KeyRound, RotateCw, ShieldAlert } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { withBasePath } from "@/lib/app-path";
import { copyText } from "@/lib/client-clipboard";
import { formatMcpClientConfig, type McpClient, type McpClientSystem } from "@/lib/mcp-client-config";
import styles from "./mcp-settings.module.css";

const tokenEndpoint = withBasePath("/api/profile/mcp-token");
type TokenAction = "generate" | "reveal" | "rotate" | "revoke";
type RequestAction = TokenAction | "copy";
type TokenStatus = { enabled: boolean; configured: boolean };

const clients = {
  codex: {
    label: "Codex",
    file: "~/.codex/config.toml",
    reload: "重新打开会话，在 MCP 服务器列表确认 oxygen-prototype 已连接。CLI 可用 codex mcp list 查看配置，用 /mcp 查看会话连接状态。",
    docs: "https://learn.chatgpt.com/docs/extend/mcp?surface=cli",
  },
  cursor: {
    label: "Cursor",
    file: "~/.cursor/mcp.json",
    reload: "重载 Cursor，在设置的 MCP 页面确认 oxygen-prototype 已连接。",
    docs: "https://cursor.com/docs/mcp",
  },
};

function workspaceIsAbsolute(path: string, system: McpClientSystem) {
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  return system === "windows" ? /^(?:[A-Za-z]:[\\/]|\\\\)/.test(path) : path.startsWith("/");
}

export function McpSettings({ enabled, manageUrl }: { enabled: boolean; manageUrl: string }) {
  const [status, setStatus] = useState<TokenStatus | null>(null);
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [token, setToken] = useState("");
  const [client, setClient] = useState<McpClient>("codex");
  const [system, setSystem] = useState<McpClientSystem>("windows");
  const [workspace, setWorkspace] = useState("");
  const [busy, setBusy] = useState<RequestAction | null>(null);
  const [confirmation, setConfirmation] = useState<"rotate" | "revoke" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [manualConfig, setManualConfig] = useState("");
  const selected = clients[client];
  const available = enabled && (status?.enabled ?? true);
  const directory = workspace.trim();
  const invalidWorkspace = Boolean(directory) && !workspaceIsAbsolute(directory, system);
  const workspaceRequired = client === "codex";
  const cannotCopy = !status?.configured || Boolean(busy) || invalidWorkspace || (workspaceRequired && !directory);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const response = await fetch(tokenEndpoint, { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok || typeof result?.enabled !== "boolean" || typeof result.configured !== "boolean") {
          throw new Error(result?.message || "无法获取 Token 状态，请重试。");
        }
        if (!controller.signal.aborted) setStatus(result);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "无法获取 Token 状态，请重试。");
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, [enabled, statusAttempt]);

  function clearFeedback() {
    setError("");
    setMessage("");
    setManualConfig("");
  }

  async function runAction(action: RequestAction) {
    if (busy || !available || !status) return;
    setBusy(action);
    clearFeedback();
    try {
      const response = await fetch(tokenEndpoint, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: action === "copy" ? "reveal" : action }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.configured !== "boolean") {
        if ((action === "reveal" || action === "copy") && response.status === 404) {
          setToken("");
          setStatusAttempt((attempt) => attempt + 1);
        }
        throw new Error(result?.message || "操作失败，请重试。");
      }
      setStatus({ enabled: true, configured: result.configured });
      if (action === "reveal" || action === "copy") {
        if (typeof result.token !== "string" || !result.token) {
          setToken("");
          throw new Error("当前没有可用的 Token，请先生成。");
        }
        if (action === "reveal") {
          setToken(result.token);
        } else {
          const configuration = formatMcpClientConfig({ client, system, manageUrl, token: result.token, workspace });
          const copied = await copyText(configuration).catch(() => false);
          if (copied) {
            setMessage(`${selected.label} MCP 配置已复制。`);
          } else {
            setManualConfig(configuration);
            setError("浏览器未授权复制，可手动复制下方配置。");
          }
        }
      } else {
        setToken("");
        setMessage(
          action === "revoke" ? "Token 已撤销。"
            : action === "rotate" ? "Token 已刷新，请重新复制配置。"
            : "Token 已生成，可以复制 MCP 配置。",
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={`page-panel-body ${styles.body}`}>
      <p className={styles.intro}>连接本机的 Codex 或 Cursor，让 AI 查询原型、上传文件并发布新版本。</p>
      {available ? (
        <>
          <section className={styles.section} aria-labelledby="mcp-token-heading">
            <header className={styles.sectionHeader}>
              <h2 id="mcp-token-heading">MCP Token</h2>
              {status ? (
                <span className={status.configured ? styles.active : styles.inactive}>
                  {status.configured ? "已生成" : "未生成"}
                </span>
              ) : null}
            </header>
            <p>Token 绑定当前账号。刷新或撤销后，旧配置立即失效。</p>
            <div className={styles.actions}>
              {status?.configured ? (
                <>
                  <div className={styles.tokenField}>
                    <input aria-label="MCP Token" autoComplete="off" spellCheck={false} className="ui-input" type={token ? "text" : "password"} readOnly value={token || "••••••••••••••••••••••••"} />
                    <button
                      className="icon-button"
                      type="button"
                      title={token ? "隐藏 Token" : "显示 Token"}
                      aria-label={token ? "隐藏 Token" : "显示 Token"}
                      disabled={Boolean(busy)}
                      onClick={() => {
                        if (token) {
                          setToken("");
                          setManualConfig("");
                        } else {
                          void runAction("reveal");
                        }
                      }}
                    >
                      {token ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                  </div>
                  <button className="ui-button" type="button" disabled={Boolean(busy)} onClick={() => setConfirmation("rotate")}>
                    <RotateCw size={14} aria-hidden="true" />刷新
                  </button>
                  <button className="ui-button ui-button-danger" type="button" disabled={Boolean(busy)} onClick={() => setConfirmation("revoke")}>
                    撤销
                  </button>
                </>
              ) : status ? (
                <button className="ui-button ui-button-primary" type="button" disabled={Boolean(busy)} onClick={() => void runAction("generate")}>
                  <KeyRound size={14} aria-hidden="true" />生成 Token
                </button>
              ) : error ? (
                <button className="ui-button" type="button" onClick={() => {
                  clearFeedback();
                  setStatusAttempt((attempt) => attempt + 1);
                }}>重试</button>
              ) : <p role="status">正在读取 Token 状态…</p>}
            </div>
          </section>

          {error && !manualConfig ? <p className={`field-error ${styles.error}`} role="alert">{error}</p> : null}

          <section className={styles.section} aria-labelledby="mcp-client-heading">
            <header className={styles.sectionHeader}><h2 id="mcp-client-heading">客户端配置</h2></header>
            <div className={styles.selectors}>
              <label className="form-field">
                <span className="form-label">客户端</span>
                <select className="ui-select" value={client} disabled={Boolean(busy)} onChange={(event) => {
                  setClient(event.target.value as McpClient);
                  clearFeedback();
                }}>
                  <option value="codex">Codex</option>
                  <option value="cursor">Cursor</option>
                </select>
              </label>
              <label className="form-field">
                <span className="form-label">操作系统</span>
                <select className="ui-select" value={system} disabled={Boolean(busy)} onChange={(event) => {
                  setSystem(event.target.value as McpClientSystem);
                  clearFeedback();
                }}>
                  <option value="windows">Windows</option>
                  <option value="unix">macOS / Linux</option>
                </select>
              </label>
            </div>
            <label className="form-field">
              <span className="form-label">工作区目录{workspaceRequired ? "" : "（选填）"}</span>
              <input
                className="ui-input"
                placeholder={system === "windows" ? "D:\\work\\prototype" : "/Users/name/work/prototype"}
                value={workspace}
                aria-invalid={invalidWorkspace}
                aria-required={workspaceRequired}
                aria-describedby="mcp-workspace-help"
                autoComplete="off"
                spellCheck={false}
                disabled={Boolean(busy)}
                onChange={(event) => {
                  setWorkspace(event.target.value);
                  clearFeedback();
                }}
              />
              <span id="mcp-workspace-help" className={invalidWorkspace ? "field-error" : "field-help"}>
                {invalidWorkspace ? "请输入此系统的绝对路径。"
                  : workspaceRequired ? "填写本机原型文件所在目录的绝对路径，允许 Codex 从该目录上传文件。"
                    : "使用 Cursor 当前工作区，也可填写绝对路径。"}
              </span>
            </label>
            <div className={styles.actions}>
              <button className="ui-button ui-button-primary" type="button" disabled={cannotCopy} onClick={() => void runAction("copy")}>
                <Copy size={14} aria-hidden="true" />{busy === "copy" ? "正在复制…" : "复制 MCP 配置"}
              </button>
            </div>
            {manualConfig ? (
              <>
                <p className={`field-error ${styles.error}`} role="alert">{error}</p>
                <label className="form-field">
                  <span className="form-label">MCP 配置</span>
                  <textarea className={`ui-input ${styles.configFallback}`} readOnly rows={8} value={manualConfig} onFocus={(event) => event.target.select()} />
                </label>
              </>
            ) : null}
            {message ? <p className={styles.success} role="status">{message}</p> : null}
          </section>

          <section className={styles.section} aria-labelledby="mcp-usage-heading">
            <header className={styles.sectionHeader}><h2 id="mcp-usage-heading">连接与发布</h2></header>
            <ol className={styles.steps}>
              <li>在本机安装 Node.js 22。把复制的配置交给 {selected.label}，让它合并到 <code>{selected.file}</code> 并保留已有服务器配置。</li>
              <li>{selected.reload}</li>
              <li>在「我的原型」或「部门原型」点「复制原型 ID」，再告诉 AI「把当前工作区的 dist 更新到原型 &lt;原型 ID&gt;」。</li>
              <li>重新复制配置即可使用文档工具。告诉 AI「把工作区的说明.md 上传到原型 &lt;原型 ID&gt;」。省略类型时归入「其他」。更新已有文档时，请提供文档 ID。</li>
            </ol>
            <a className={styles.link} href={selected.docs} target="_blank" rel="noreferrer">
              {selected.label} MCP 文档<ExternalLink size={14} aria-hidden="true" />
            </a>
          </section>
        </>
      ) : (
        <div className={styles.unavailable} role="status">
          <span className={styles.availabilityIcon} aria-hidden="true"><ShieldAlert size={18} /></span>
          <div>
            <strong>MCP 接入暂不可用</strong>
            <p>请使用已配置 HTTPS 和独立预览地址的平台入口。</p>
          </div>
        </div>
      )}
      {confirmation ? (
        <ConfirmDialog
          open
          title={confirmation === "rotate" ? "刷新 MCP Token？" : "撤销 MCP Token？"}
          description={confirmation === "rotate"
            ? "已连接的客户端将失去访问权限，请重新复制配置。"
            : "所有使用当前 Token 的客户端将失去访问权限。"}
          confirmLabel={confirmation === "rotate" ? "确认刷新" : "确认撤销"}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => {
            setConfirmation(null);
            void runAction(confirmation);
          }}
        />
      ) : null}
    </div>
  );
}
