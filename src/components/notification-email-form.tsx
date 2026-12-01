"use client";

import { useState, type FormEvent } from "react";
import { withBasePath } from "@/lib/app-path";

export function NotificationEmailForm({ email, configured, className }: { email: string; configured: boolean; className?: string }) {
  const [value, setValue] = useState(email);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(withBasePath("/api/profile/notification-email"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result || (typeof result.email !== "string" && result.email !== null)) {
        setError(result?.message || "保存失败，请重试。");
        return;
      }
      setValue(result.email ?? "");
      setMessage(result.email ? "通知邮箱已保存。" : "通知邮箱已清空。");
    } catch {
      setError("保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={className}>
      <label className="form-field">
        <span>通知邮箱（选填）</span>
        <input
          className="ui-input"
          type="email"
          name="email"
          autoComplete="email"
          maxLength={254}
          disabled={busy}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setMessage("");
            setError("");
          }}
        />
      </label>
      <div>
        <button className="ui-button ui-button-primary" type="submit" disabled={busy}>
          {busy ? "保存中…" : "保存邮箱"}
        </button>
      </div>
      {!configured ? <p>邮件服务待管理员配置。</p> : null}
      {message ? <p role="status">{message}</p> : null}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </form>
  );
}
