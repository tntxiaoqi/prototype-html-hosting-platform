"use client";

import { useEffect, useState } from "react";
import { Copy, ExternalLink, Eye, EyeOff, KeyRound, RotateCw, ShieldAlert } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { withBasePath } from "@/lib/app-path";
import { copyText } from "@/lib/client-clipboard";
import { formatMcpClientConfig, type McpClient, type McpClientSystem } from "@/lib/mcp-client-config";
import { McpUsageGuide } from "./mcp-usage-guide";
import styles from "./mcp-settings.module.css";

const tokenEndpoint = withBasePath("/api/profile/mcp-token");
type TokenAction = "generate" | "reveal" | "rotate" | "revoke";
type RequestAction = TokenAction | "copy";
type TokenStatus = { enabled: boolean; configured: boolean };

const clients = {
  codex: {
    label: "Codex",
    file: "~/.codex/config.toml",
    reload: "重新打开 Codex 和当前项目。",
    docs: "https://learn.chatgpt.com/docs/extend/mcp?surface=cli",
  },
  cursor: {
    label: "Cursor",
    file: "~/.cursor/mcp.json",
    reload: "重新打开 Cursor 和当前项目。",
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
      <div className={styles.overview}>
        <p className={styles.intro}>把氧屋连接到电脑上的 Codex 或 Cursor。连接后，可以直接让 AI 找原型、查看历史版本，或上传文件。</p>
        <nav className={styles.jumpLinks} aria-label="本页导航">
          {available ? <a href="#mcp-setup">首次连接</a> : null}
          <a href="#mcp-guide">使用说明</a>
          <a href="#mcp-faq">常见问题</a>
        </nav>
      </div>
      {available ? (
        <div id="mcp-setup" className={styles.setup}>
          <div className={styles.setupForm}>
          <section className={styles.section} aria-labelledby="mcp-token-heading">
            <header className={styles.sectionHeader}>
              <h2 id="mcp-token-heading">1. 准备个人凭证</h2>
              {status ? (
                <span className={status.configured ? styles.active : styles.inactive}>
                  {status.configured ? "已生成" : "未生成"}
                </span>
              ) : null}
            </header>
            <p>首次连接时生成 Token。客户端用它以你的身份访问平台，请自己保管。</p>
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
            <header className={styles.sectionHeader}><h2 id="mcp-client-heading">2. 选择客户端并复制配置</h2></header>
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

          </div>
          <section className={styles.section + " " + styles.connect} aria-labelledby="mcp-usage-heading">
            <header className={styles.sectionHeader}><h2 id="mcp-usage-heading">3. 安装配置并检查连接</h2></header>
            <ol className={styles.steps}>
              <li>电脑需要 Node.js 22 或更新版本。第一次安装可请团队同事协助。 <a className={styles.link} href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">下载 Node.js</a></li>
              <li>打开 <code>{selected.file}</code>，把上一步复制的配置合并进去。如果已有氧屋配置，只替换 <code>oxygen-prototype</code> 这一项。配置文件含个人 Token，请在本机编辑。</li>
              <li>{selected.reload}</li>
              <li>在聊天框输入 <strong>请检查氧屋原型 MCP 是否已连接，连接后列出我能查看的原型。</strong></li>
            </ol>
            <a className={styles.link} href={selected.docs} target="_blank" rel="noreferrer">
              {selected.label} 配置帮助<ExternalLink size={14} aria-hidden="true" />
            </a>
          </section>
        </div>
      ) : (
        <div className={styles.unavailable} role="status">
          <span className={styles.availabilityIcon} aria-hidden="true"><ShieldAlert size={18} /></span>
          <div>
            <strong>MCP 接入暂不可用</strong>
            <p>请使用已配置 HTTPS 和独立预览地址的平台入口。</p>
          </div>
        </div>
      )}
      <McpUsageGuide />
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
