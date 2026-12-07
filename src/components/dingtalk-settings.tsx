"use client";

import { useState, type FormEvent } from "react";
import { withBasePath } from "@/lib/app-path";
import styles from "./ai-assistant-settings.module.css";

export function DingTalkSettings({ clientId: initialClientId, agentId: initialAgentId, secretSaved, callbackUrl, demoMode, loginEnabled: initialLoginEnabled }: {
  clientId: string; agentId: string; secretSaved: boolean; callbackUrl: string; demoMode: boolean; loginEnabled: boolean;
}) {
  const [clientId, setClientId] = useState(initialClientId);
  const [agentId, setAgentId] = useState(initialAgentId);
  const [clientSecret, setClientSecret] = useState("");
  const [loginEnabled, setLoginEnabled] = useState(initialLoginEnabled);
  const [savedClientId, setSavedClientId] = useState(secretSaved ? initialClientId : "");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; message: string }>();
  const hasCurrentSecret = Boolean(savedClientId && clientId.trim() === savedClientId);
  const canSubmit = !demoMode && !busy && Boolean(clientId.trim() && agentId.trim() && (hasCurrentSecret || clientSecret.trim()));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const save = submitter instanceof HTMLButtonElement && submitter.value === "save";
    setBusy(save ? "save" : "test");
    setNotice(undefined);
    try {
      const response = await fetch(withBasePath("/api/admin/dingtalk"), {
        method: save ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, agentId, clientSecret: clientSecret.trim() || undefined, loginEnabled: save ? loginEnabled : undefined }),
      });
      const { message } = await response.json();
      setNotice({ error: !response.ok, message });
      if (response.ok && save) {
        setSavedClientId(clientId.trim());
        setClientSecret("");
      }
    } catch {
      setNotice({ error: true, message: "请求失败，请稍后重试。" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} autoComplete="off">
      <p className={styles.description}>在钉钉开放平台打开企业内部应用，填写应用凭据和 AgentId。</p>
      <label className="form-field">
        <span className="form-label">Client ID</span>
        <input className="ui-input" value={clientId} onChange={(event) => setClientId(event.target.value)}
          maxLength={128} spellCheck={false} disabled={demoMode || !!busy} required />
      </label>
      <label className="form-field">
        <span className="form-label">Client Secret</span>
        <input className="ui-input" type="password" autoComplete="new-password" value={clientSecret}
          onChange={(event) => setClientSecret(event.target.value)} maxLength={512} spellCheck={false}
          disabled={demoMode || !!busy} aria-describedby="dingtalk-secret-help" required={!hasCurrentSecret} />
        <span id="dingtalk-secret-help" className="field-help">{hasCurrentSecret
          ? "密钥已加密保存。留空会继续使用已保存的密钥。" : "填写钉钉开放平台显示的应用密钥。"}</span>
      </label>
      <label className="form-field">
        <span className="form-label">AgentId</span>
        <input className="ui-input" inputMode="numeric" pattern="[1-9][0-9]{0,15}" value={agentId}
          onChange={(event) => setAgentId(event.target.value)} maxLength={16} disabled={demoMode || !!busy} required />
      </label>
      <label className="form-field">
        <span className="form-label">授权回调地址</span>
        <input className="ui-input" value={callbackUrl} readOnly placeholder="管理站点需配置有效的 HTTPS 地址" />
        <span className="field-help">将此地址添加到钉钉应用的登录授权回调设置。</span>
      </label>
      <label className="form-field">
        <span className="form-label">
          <input type="checkbox" checked={loginEnabled}
            onChange={(event) => setLoginEnabled(event.target.checked)} disabled={demoMode || !!busy} /> 启用钉钉扫码登录
        </span>
        <span className="field-help">开启后，企业应用授权范围内的成员可扫码开户，并自行选择平台部门。</span>
      </label>
      {demoMode ? <p className="inline-error">当前为演示模式，请在连接数据库的部署中配置。</p> : null}
      <div className={styles.actions}>
        <button type="submit" value="test" className="ui-button" disabled={!canSubmit}>{busy === "test" ? "正在测试…" : "测试连接"}</button>
        <button type="submit" value="save" className="ui-button ui-button-primary" disabled={!canSubmit}>{busy === "save" ? "正在保存…" : "保存配置"}</button>
      </div>
      {notice ? <p className={notice.error ? "inline-error" : styles.success} role={notice.error ? "alert" : "status"}>{notice.message}</p> : null}
    </form>
  );
}
