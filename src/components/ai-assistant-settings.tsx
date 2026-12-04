"use client";

import { useState, type FormEvent } from "react";
import { PagePanel } from "@/components/page-panel";
import { withBasePath } from "@/lib/app-path";
import { AI_PROVIDERS, aiProviders, type AiAssistantConfiguration, type AiProvider } from "@/lib/ai-assistant-providers";
import styles from "./ai-assistant-settings.module.css";

export function AiAssistantSettings({ initialConfiguration, demoMode, navigation }: {
  initialConfiguration: AiAssistantConfiguration;
  demoMode: boolean;
  navigation: React.ReactNode;
}) {
  const [configuration, setConfiguration] = useState(initialConfiguration);
  const [provider, setProvider] = useState(initialConfiguration.activeProvider);
  const [model, setModel] = useState(initialConfiguration.providers[initialConfiguration.activeProvider].model);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);
  const providerSettings = configuration.providers[provider];
  const { label, models, apiKeyUrl } = aiProviders[provider];
  const canTest = Boolean(apiKey.trim()) || providerSettings.configured;
  const canSave = Boolean(apiKey.trim()) || (providerSettings.configured &&
    (provider !== configuration.activeProvider || model !== providerSettings.model));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const save = button instanceof HTMLButtonElement && button.value === "save";
    const key = apiKey.trim();
    setBusy(save ? "save" : "test");
    setNotice(null);
    try {
      const response = await fetch(withBasePath("/api/admin/ai-assistant"), {
        method: save ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model, apiKey: key || undefined }),
      });
      const result = await response.json();
      setNotice({ error: !response.ok, message: result.message });
      if (response.ok && save) {
        setApiKey("");
        setConfiguration((current) => ({
          activeProvider: provider,
          providers: {
            ...current.providers,
            [provider]: key ? { configured: true, source: "database", model } : { ...current.providers[provider], model },
          },
        }));
      }
    } catch {
      setNotice({ error: true, message: "请求失败，请稍后重试。" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <PagePanel title="AI 助手配置" actions={navigation}>
      <form className={styles.form} onSubmit={submit} autoComplete="off">
        <label className="form-field">
          <span className="form-label">AI 服务商</span>
          <select className="ui-input" value={provider} disabled={busy !== null} onChange={(event) => {
            const selected = event.target.value as AiProvider;
            setProvider(selected);
            setModel(configuration.providers[selected].model);
            setApiKey("");
            setNotice(null);
          }}>
            {AI_PROVIDERS.map((option) => <option key={option} value={option}>{aiProviders[option].label}</option>)}
          </select>
        </label>
        <div className="form-field">
          <label className="form-label" htmlFor="ai-assistant-model">模型</label>
          <select id="ai-assistant-model" className="ui-input" value={model} disabled={busy !== null} onChange={(event) => {
            setModel(event.target.value);
            setNotice(null);
          }}>
            {models.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
        <dl className={styles.details}>
          <div><dt>当前服务</dt><dd>{aiProviders[configuration.activeProvider].label} · <code>{configuration.providers[configuration.activeProvider].model}</code></dd></div>
          <div><dt>API Key 状态</dt><dd>{
            providerSettings.configured
              ? providerSettings.source === "database" ? "已在后台配置" : "来自服务器环境变量"
              : providerSettings.source === "database" ? "已保存的密钥无法读取" : "尚未配置"
          }</dd></div>
        </dl>
        {demoMode ? <p className="inline-error">当前为演示模式，请在连接数据库的部署中配置。</p> : null}
        <label className="form-field">
          <span className="form-label">{provider === "codex" ? "OpenAI API Key" : "DeepSeek API Key"}</span>
          <input
            className="ui-input"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            aria-describedby="ai-key-help"
            maxLength={512}
            value={apiKey}
            disabled={demoMode || busy !== null}
            onChange={(event) => {
              setApiKey(event.target.value);
              setNotice(null);
            }}
          />
        </label>
        <p id="ai-key-help" className={styles.description}>已配置密钥时可留空。验证并保存后，所选模型将用于原型版本分析。</p>
        <a className={styles.link} href={apiKeyUrl} target="_blank" rel="noreferrer">创建 {provider === "codex" ? "OpenAI" : "DeepSeek"} API Key</a>
        {provider !== configuration.activeProvider && !demoMode ? <p className={styles.description}>切换到 {label} 后，各项目须重新开启 AI 分析。</p> : null}
        <div className={styles.actions}>
          <button className="ui-button" type="submit" value="test" disabled={demoMode || busy !== null || !canTest}>
            {busy === "test" ? "测试中…" : "测试连接"}
          </button>
          <button className="ui-button ui-button-primary" type="submit" value="save" disabled={demoMode || busy !== null || !canSave}>
            {busy === "save" ? "验证并保存中…" : "验证并保存"}
          </button>
        </div>
        {notice ? <p className={notice.error ? "inline-error" : styles.success} role={notice.error ? "alert" : "status"}>{notice.message}</p> : null}
      </form>
    </PagePanel>
  );
}
