"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { withBasePath } from "@/lib/app-path";
import type { Department } from "@/lib/types";

function departmentOptions(departments: Department[]) {
  const byId = new Map(departments.map((department) => [department.id, department]));
  return departments.map((department) => {
    const names = [department.name];
    const visited = new Set([department.id]);
    let parent = department.parentId ? byId.get(department.parentId) : undefined;
    while (parent && !visited.has(parent.id)) {
      names.unshift(parent.name);
      visited.add(parent.id);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return { id: department.id, label: names.join(" / ") };
  });
}

export function DingTalkOnboardingForm({ displayName, dingTalkMobile, departments }: {
  displayName: string;
  dingTalkMobile: string | null;
  departments: Department[];
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [needsNewScan, setNeedsNewScan] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || needsNewScan) return;
    const data = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    try {
      const response = await fetch(withBasePath("/api/auth/dingtalk/complete"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(data.entries())),
      });
      const result = await response.json();
      if (response.ok) {
        window.location.assign(result.next);
        return;
      }
      setError(result.message ?? "暂时无法创建账号，请稍后重试。");
      if ([403, 409, 410].includes(response.status)) setNeedsNewScan(true);
    } catch {
      setError("暂时无法创建账号，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-form-wrap">
      <h1 className="auth-form-title">完善信息</h1>
      <p className="auth-form-desc">确认后将创建平台账号并绑定当前钉钉账号。</p>
      <form className="auth-form" onSubmit={submit}>
        <label className="form-field">
          <span className="form-label form-label-required">用户名</span>
          <input className="ui-input" name="name" defaultValue={displayName} autoComplete="name" maxLength={20} required />
        </label>
        <label className="form-field">
          <span className="form-label form-label-required">部门</span>
          <select className="ui-input" name="departmentId" defaultValue="" required>
            <option value="" disabled>请选择所属部门</option>
            {departmentOptions(departments).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">{dingTalkMobile ? "手机号" : "手机号（选填）"}</span>
          <input className="ui-input" type="tel" name={dingTalkMobile ? undefined : "mobile"} defaultValue={dingTalkMobile ?? ""}
            readOnly={Boolean(dingTalkMobile)} autoComplete="tel" maxLength={24} />
        </label>
        {departments.length === 0 && <p className="field-error" role="alert">平台尚未设置部门，请联系管理员。</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        {needsNewScan ? (
          <Link className="ui-button auth-submit" href="/login">返回登录</Link>
        ) : (
          <button className="ui-button ui-button-primary auth-submit" type="submit" disabled={loading || departments.length === 0}>
            {loading ? "正在提交…" : "完成并登录"}
          </button>
        )}
      </form>
      <div className="auth-switch">
        已有账号？<Link href="/login?returnTo=%2Fprofile">登录后绑定</Link>
      </div>
    </div>
  );
}
